//! Git operations on a Scoria vault using the installed Git executable.

use std::io::{self, Read};
use std::path::Path;
use std::process::{Command, Output, Stdio};
use std::thread;
use std::time::{Duration, Instant};

#[derive(Clone, Copy)]
pub enum Operation {
    Status,
    Diff,
    Commit,
    Pull,
    Push,
    Sync,
}

pub enum Outcome {
    Status(String),
    Diff { staged: String, unstaged: String },
    Committed(bool),
    Pulled,
    Pushed,
    Synced,
}

/// How long a Git process that stays on this machine may run.
const LOCAL: Duration = Duration::from_secs(60);
/// How long one that talks to a remote may: a push held up by a prompt
/// nobody can answer must not keep the vault's Git commands busy for good.
const NETWORK: Duration = Duration::from_secs(300);

fn invoke(root: &Path, args: &[&str], limit: Duration) -> io::Result<Output> {
    let mut command = Command::new("git");
    command
        .current_dir(root)
        .env_remove("GIT_DIR")
        .env_remove("GIT_WORK_TREE")
        .env_remove("GIT_INDEX_FILE")
        .env("GIT_TERMINAL_PROMPT", "0")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .arg("--no-pager")
        .args(args);
    #[cfg(windows)]
    {
        // CREATE_NO_WINDOW: a windowed app would flash a console per call.
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }
    let mut child = command.spawn()?;
    let stdout = drain(child.stdout.take());
    let stderr = drain(child.stderr.take());
    let deadline = Instant::now() + limit;
    let mut pause = Duration::from_millis(1);
    let status = loop {
        if let Some(status) = child.try_wait()? {
            break status;
        }
        if Instant::now() >= deadline {
            // The readers are left behind on purpose: a helper Git started
            // may outlive it holding the pipes, and joining would wait on it.
            let _ = child.kill();
            let _ = child.wait();
            return Err(io::Error::new(
                io::ErrorKind::TimedOut,
                format!("no answer after {} s", limit.as_secs()),
            ));
        }
        thread::sleep(pause);
        pause = (pause * 2).min(Duration::from_millis(50));
    };
    Ok(Output {
        status,
        stdout: stdout.join().unwrap_or_default(),
        stderr: stderr.join().unwrap_or_default(),
    })
}

/// Reads a pipe to its end on a thread of its own, so a child that fills
/// one never blocks while the other is being read.
fn drain(pipe: Option<impl Read + Send + 'static>) -> thread::JoinHandle<Vec<u8>> {
    thread::spawn(move || {
        let mut bytes = Vec::new();
        if let Some(mut pipe) = pipe {
            let _ = pipe.read_to_end(&mut bytes);
        }
        bytes
    })
}

fn git(root: &Path, args: &[&str]) -> Result<String, String> {
    let limit = if matches!(args[0], "pull" | "push") {
        NETWORK
    } else {
        LOCAL
    };
    let output = invoke(root, args, limit).map_err(|error| match error.kind() {
        io::ErrorKind::TimedOut => format!("git {} timed out: {error}", args[0]),
        _ => format!("Could not run Git: {error}"),
    })?;
    if output.status.success() {
        Ok(String::from_utf8_lossy(&output.stdout).into_owned())
    } else {
        let detail = String::from_utf8_lossy(&output.stderr);
        let detail = detail.trim();
        Err(format!(
            "git {} failed ({}): {detail}",
            args[0], output.status
        ))
    }
}

fn require_repository(root: &Path) -> Result<(), String> {
    // An empty prefix identifies the worktree root, including linked worktrees.
    if !git(root, &["rev-parse", "--show-prefix"])?
        .trim_end_matches(['\r', '\n'])
        .is_empty()
    {
        return Err("The vault must be the root of its Git worktree".into());
    }
    Ok(())
}

/// Reads the local interval. An absent, disabled, or invalid setting yields no interval.
pub fn auto_sync_interval(root: &Path) -> Option<Duration> {
    require_repository(root).ok()?;
    let minutes: u32 = git(
        root,
        &["config", "--local", "--get", "scoria.autoSyncMinutes"],
    )
    .ok()?
    .trim()
    .parse()
    .ok()?;
    (minutes > 0).then(|| Duration::from_secs(u64::from(minutes) * 60))
}

fn require_ready(root: &Path) -> Result<(), String> {
    git(root, &["symbolic-ref", "--quiet", "HEAD"])
        .map_err(|_| "Switch to a branch before running this Git operation".to_string())?;
    for marker in [
        "MERGE_HEAD",
        "CHERRY_PICK_HEAD",
        "REVERT_HEAD",
        "rebase-merge",
        "rebase-apply",
        "sequencer",
    ] {
        let path = git(root, &["rev-parse", "--git-path", marker])?;
        if root.join(path.trim_end_matches(['\r', '\n'])).exists() {
            return Err("Finish the Git operation already in progress before syncing".into());
        }
    }
    if !git(root, &["ls-files", "--unmerged"])?.is_empty() {
        return Err("Resolve the unmerged Git files before syncing".into());
    }
    Ok(())
}

fn commit(root: &Path) -> Result<bool, String> {
    if git(
        root,
        &["status", "--porcelain=v1", "--untracked-files=normal"],
    )?
    .is_empty()
    {
        return Ok(false);
    }
    git(root, &["add", "--all", "--", "."])?;
    git(root, &["commit", "-m", "Update vault from Scoria"])?;
    Ok(true)
}

fn pull(root: &Path) -> Result<(), String> {
    git(
        root,
        &["pull", "--ff", "--no-rebase", "--no-edit", "--no-autostash"],
    )?;
    Ok(())
}

fn push(root: &Path) -> Result<(), String> {
    git(root, &["push", "--no-follow-tags"])?;
    Ok(())
}

impl Operation {
    /// Runs this operation at the root of a Git worktree.
    pub fn run(self, root: &Path) -> Result<Outcome, String> {
        require_repository(root)?;
        if !matches!(self, Self::Status | Self::Diff) {
            require_ready(root)?;
        }
        let outcome = match self {
            Self::Status => Outcome::Status(git(root, &["status", "--short", "--branch"])?),
            Self::Diff => Outcome::Diff {
                staged: git(
                    root,
                    &["diff", "--no-ext-diff", "--no-textconv", "--cached"],
                )?,
                unstaged: git(root, &["diff", "--no-ext-diff", "--no-textconv"])?,
            },
            Self::Commit => Outcome::Committed(commit(root)?),
            Self::Pull => {
                pull(root)?;
                Outcome::Pulled
            }
            Self::Push => {
                push(root)?;
                Outcome::Pushed
            }
            Self::Sync => {
                git(root, &["rev-parse", "--verify", "@{upstream}"])?;
                commit(root)?;
                pull(root)?;
                push(root)?;
                Outcome::Synced
            }
        };
        Ok(outcome)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn run(root: &Path, args: &[&str]) -> String {
        git(root, args).unwrap_or_else(|error| panic!("git {args:?}: {error}"))
    }

    /// A repository on `main` that commits without the developer's identity,
    /// signing key or hooks.
    fn configure(root: &Path) {
        for (key, value) in [
            ("user.name", "Scoria test"),
            ("user.email", "test@scoria.invalid"),
            ("commit.gpgsign", "false"),
            ("core.hooksPath", "no-hooks"),
            ("core.autocrlf", "false"),
        ] {
            run(root, &["config", "--local", key, value]);
        }
    }

    fn repository(root: &Path) {
        std::fs::create_dir_all(root).expect("a folder");
        run(root, &["init", "--quiet", "--initial-branch=main"]);
        configure(root);
    }

    /// A bare remote and two clones of it that share one commit.
    fn clones(dir: &Path) -> (PathBuf, PathBuf, PathBuf) {
        let (remote, a, b) = (dir.join("remote.git"), dir.join("a"), dir.join("b"));
        std::fs::create_dir_all(&remote).expect("a folder");
        run(
            &remote,
            &["init", "--quiet", "--bare", "--initial-branch=main"],
        );
        repository(&a);
        std::fs::write(a.join("Note.md"), "one\n").expect("a note");
        assert!(matches!(
            Operation::Commit.run(&a),
            Ok(Outcome::Committed(true))
        ));
        let url = remote.to_str().expect("a UTF-8 path");
        run(&a, &["remote", "add", "origin", url]);
        run(&a, &["push", "--quiet", "--set-upstream", "origin", "main"]);
        run(dir, &["clone", "--quiet", url, "b"]);
        configure(&b);
        (remote, a, b)
    }

    fn message(result: Result<Outcome, String>) -> String {
        match result {
            Ok(_) => panic!("the operation went through"),
            Err(message) => message,
        }
    }

    #[test]
    fn a_folder_outside_a_repository_is_refused() {
        let dir = tempfile::tempdir().expect("a temp dir");
        // Nothing to learn on a machine whose temp dir is inside a repository.
        if git(dir.path(), &["rev-parse", "--show-prefix"]).is_ok() {
            return;
        }
        assert!(Operation::Status.run(dir.path()).is_err());
        assert_eq!(auto_sync_interval(dir.path()), None);
    }

    #[test]
    fn a_vault_below_the_worktree_root_is_refused() {
        let dir = tempfile::tempdir().expect("a temp dir");
        repository(dir.path());
        let vault = dir.path().join("notes");
        std::fs::create_dir_all(&vault).expect("a folder");
        assert!(message(Operation::Status.run(&vault)).contains("root of its Git worktree"));
        assert!(Operation::Status.run(dir.path()).is_ok());
    }

    #[test]
    fn commit_takes_every_change_and_says_when_there_is_none() {
        let dir = tempfile::tempdir().expect("a temp dir");
        repository(dir.path());
        std::fs::write(dir.path().join("Note.md"), "one\n").expect("a note");
        assert!(matches!(
            Operation::Commit.run(dir.path()),
            Ok(Outcome::Committed(true))
        ));
        assert!(matches!(
            Operation::Commit.run(dir.path()),
            Ok(Outcome::Committed(false))
        ));
        std::fs::write(dir.path().join("Note.md"), "two\n").expect("a note");
        std::fs::write(dir.path().join("New.md"), "new\n").expect("a note");
        assert!(matches!(
            Operation::Commit.run(dir.path()),
            Ok(Outcome::Committed(true))
        ));
        assert_eq!(run(dir.path(), &["status", "--porcelain=v1"]), "");
        assert_eq!(
            run(dir.path(), &["rev-list", "--count", "HEAD"]).trim(),
            "2"
        );
    }

    #[test]
    fn diff_tells_staged_from_unstaged() {
        let dir = tempfile::tempdir().expect("a temp dir");
        repository(dir.path());
        std::fs::write(dir.path().join("A.md"), "a\n").expect("a note");
        std::fs::write(dir.path().join("B.md"), "b\n").expect("a note");
        Operation::Commit.run(dir.path()).expect("commits");
        std::fs::write(dir.path().join("A.md"), "a staged\n").expect("a note");
        run(dir.path(), &["add", "A.md"]);
        std::fs::write(dir.path().join("B.md"), "b unstaged\n").expect("a note");
        match Operation::Diff.run(dir.path()) {
            Ok(Outcome::Diff { staged, unstaged }) => {
                assert!(staged.contains("+a staged") && !staged.contains("B.md"));
                assert!(unstaged.contains("+b unstaged") && !unstaged.contains("A.md"));
            }
            _ => panic!("no diff"),
        }
    }

    #[test]
    fn a_detached_head_is_refused() {
        let dir = tempfile::tempdir().expect("a temp dir");
        repository(dir.path());
        std::fs::write(dir.path().join("Note.md"), "one\n").expect("a note");
        Operation::Commit.run(dir.path()).expect("commits");
        run(dir.path(), &["checkout", "--quiet", "--detach"]);
        assert!(message(Operation::Commit.run(dir.path())).contains("Switch to a branch"));
        assert!(Operation::Status.run(dir.path()).is_ok());
    }

    #[test]
    fn sync_needs_an_upstream() {
        let dir = tempfile::tempdir().expect("a temp dir");
        repository(dir.path());
        std::fs::write(dir.path().join("Note.md"), "one\n").expect("a note");
        Operation::Commit.run(dir.path()).expect("commits");
        std::fs::write(dir.path().join("Note.md"), "two\n").expect("a note");
        assert!(Operation::Sync.run(dir.path()).is_err());
        // Refused before the commit, so nothing was half done.
        assert_ne!(run(dir.path(), &["status", "--porcelain=v1"]), "");
    }

    #[test]
    fn sync_carries_a_change_from_one_clone_to_the_other() {
        let dir = tempfile::tempdir().expect("a temp dir");
        let (_, a, b) = clones(dir.path());
        std::fs::write(a.join("FromA.md"), "a\n").expect("a note");
        std::fs::write(b.join("FromB.md"), "b\n").expect("a note");
        assert!(matches!(Operation::Sync.run(&a), Ok(Outcome::Synced)));
        // The histories have diverged: this one merges, then pushes.
        assert!(matches!(Operation::Sync.run(&b), Ok(Outcome::Synced)));
        assert!(matches!(Operation::Sync.run(&a), Ok(Outcome::Synced)));
        for clone in [&a, &b] {
            assert!(clone.join("FromA.md").is_file());
            assert!(clone.join("FromB.md").is_file());
        }
        assert_eq!(
            run(&a, &["rev-parse", "HEAD"]),
            run(&b, &["rev-parse", "HEAD"])
        );
    }

    #[test]
    fn a_conflict_stops_sync_before_the_push() {
        let dir = tempfile::tempdir().expect("a temp dir");
        let (remote, a, b) = clones(dir.path());
        std::fs::write(a.join("Note.md"), "from a\n").expect("a note");
        std::fs::write(b.join("Note.md"), "from b\n").expect("a note");
        assert!(matches!(Operation::Sync.run(&a), Ok(Outcome::Synced)));
        assert!(Operation::Sync.run(&b).is_err());
        assert_eq!(
            run(&remote, &["rev-parse", "main"]),
            run(&a, &["rev-parse", "HEAD"])
        );
        // The merge is left for Git; nothing runs over it.
        for operation in [Operation::Sync, Operation::Commit, Operation::Push] {
            assert!(message(operation.run(&b)).contains("already in progress"));
        }
        assert!(Operation::Status.run(&b).is_ok());
    }

    #[test]
    fn the_interval_is_a_positive_number_of_minutes() {
        let dir = tempfile::tempdir().expect("a temp dir");
        repository(dir.path());
        assert_eq!(auto_sync_interval(dir.path()), None);
        for (value, interval) in [
            ("15", Some(Duration::from_secs(900))),
            ("0", None),
            ("-5", None),
            ("soon", None),
        ] {
            run(
                dir.path(),
                &["config", "--local", "scoria.autoSyncMinutes", value],
            );
            assert_eq!(auto_sync_interval(dir.path()), interval, "{value}");
        }
    }

    #[test]
    fn a_git_that_never_answers_is_given_up_on() {
        let dir = tempfile::tempdir().expect("a temp dir");
        repository(dir.path());
        let started = Instant::now();
        let error = invoke(
            dir.path(),
            &["-c", "alias.hang=!sleep 5", "hang"],
            Duration::from_millis(200),
        )
        .expect_err("the limit passes first");
        assert_eq!(error.kind(), io::ErrorKind::TimedOut);
        assert!(started.elapsed() < Duration::from_secs(4));
    }
}
