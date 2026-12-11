//! Git operations on a Scoria vault using the installed Git executable.

use std::io;
use std::path::Path;
use std::process::{Command, Output, Stdio};
use std::time::Duration;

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

fn invoke(root: &Path, args: &[&str]) -> io::Result<Output> {
    Command::new("git")
        .current_dir(root)
        .env_remove("GIT_DIR")
        .env_remove("GIT_WORK_TREE")
        .env_remove("GIT_INDEX_FILE")
        .env("GIT_TERMINAL_PROMPT", "0")
        .stdin(Stdio::null())
        .arg("--no-pager")
        .args(args)
        .output()
}

fn git(root: &Path, args: &[&str]) -> Result<String, String> {
    let output = invoke(root, args).map_err(|error| format!("Could not run Git: {error}"))?;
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
