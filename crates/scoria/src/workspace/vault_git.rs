use std::io;
use std::path::Path;
use std::process::{Command, Output, Stdio};
use std::time::Duration;

#[derive(Clone, Copy)]
pub(super) enum Operation {
    Status,
    Diff,
    Commit,
    Pull,
    Push,
    Sync,
}

pub(super) enum ResultView {
    Notice(String),
    Clipboard(String, &'static str),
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

pub(super) fn interval(root: &Path) -> Option<Duration> {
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
    pub(super) fn run(self, root: &Path) -> Result<ResultView, String> {
        require_repository(root)?;
        match self {
            Self::Status => {
                let status = git(root, &["status", "--short", "--branch"])?;
                return Ok(ResultView::Clipboard(status, "Git status copied"));
            }
            Self::Diff => {
                let staged = git(
                    root,
                    &["diff", "--no-ext-diff", "--no-textconv", "--cached"],
                )?;
                let unstaged = git(root, &["diff", "--no-ext-diff", "--no-textconv"])?;
                let diff = [("Staged", staged), ("Unstaged", unstaged)]
                    .into_iter()
                    .filter(|(_, text)| !text.is_empty())
                    .map(|(label, text)| format!("{label}\n{text}"))
                    .collect::<Vec<_>>()
                    .join("\n");
                return Ok(if diff.is_empty() {
                    ResultView::Notice("No staged or unstaged diff".into())
                } else {
                    ResultView::Clipboard(diff, "Git diff copied")
                });
            }
            _ => {}
        }
        require_ready(root)?;
        let message = match self {
            Self::Commit => {
                if commit(root)? {
                    "Vault committed"
                } else {
                    "No Git changes to commit"
                }
            }
            Self::Pull => {
                pull(root)?;
                "Git pull complete"
            }
            Self::Push => {
                push(root)?;
                "Git push complete"
            }
            Self::Sync => {
                git(root, &["rev-parse", "--verify", "@{upstream}"])?;
                commit(root)?;
                pull(root)?;
                push(root)?;
                "Vault synchronized"
            }
            Self::Status | Self::Diff => unreachable!(),
        };
        Ok(ResultView::Notice(message.into()))
    }
}

impl super::Workspace {
    pub(super) fn start_git_timer(
        &mut self,
        root: std::path::PathBuf,
        cx: &mut gpui::Context<Self>,
    ) {
        self.git_timer = Some(cx.spawn(async move |this, cx| {
            let Some(interval) = cx
                .background_executor()
                .spawn(async move { interval(&root) })
                .await
            else {
                return;
            };
            loop {
                cx.background_executor().timer(interval).await;
                if this
                    .update(cx, |ws, cx| {
                        if !ws.git_busy {
                            ws.run_vault_git(Operation::Sync, cx);
                        }
                    })
                    .is_err()
                {
                    break;
                }
            }
        }));
    }

    pub(super) fn run_vault_git(&mut self, operation: Operation, cx: &mut gpui::Context<Self>) {
        let Some(root) = self.vault_root() else {
            self.report("Open a Git vault first", cx);
            return;
        };
        if self.git_busy {
            self.report("Another vault Git operation is running", cx);
            return;
        }
        if matches!(
            operation,
            Operation::Commit | Operation::Pull | Operation::Sync
        ) {
            self.flush_save(cx);
            self.flush_preview_save(cx);
            let dirty_group = self.groups.iter().any(|group| {
                group.editor.read(cx).is_dirty()
                    || group.canvas.read(cx).is_dirty()
                    || group.bases.read(cx).is_dirty()
            });
            let dirty_preview = self
                .hover_preview
                .shown
                .iter()
                .filter_map(|preview| preview.editing.as_ref())
                .any(|editor| editor.read(cx).is_dirty());
            let dirty_embed = self
                .embed_views
                .all()
                .iter()
                .any(|view| view.read(cx).is_dirty());
            if dirty_group
                || dirty_preview
                || dirty_embed
                || self.editor.read(cx).is_dirty()
                || self.canvas.read(cx).is_dirty()
                || self.bases.read(cx).is_dirty()
            {
                self.report("Save all open files before running Git", cx);
                return;
            }
        }
        self.git_busy = true;
        cx.spawn(async move |this, cx| {
            let operation_root = root.clone();
            let result = cx
                .background_executor()
                .spawn(async move { operation.run(&operation_root) })
                .await;
            this.update(cx, |ws, cx| {
                ws.git_busy = false;
                if ws.vault_root().as_ref() != Some(&root) {
                    return;
                }
                match result {
                    Ok(ResultView::Clipboard(text, message)) => {
                        cx.write_to_clipboard(gpui::ClipboardItem::new_string(text));
                        ws.report(message, cx);
                    }
                    Ok(ResultView::Notice(message)) | Err(message) => ws.report(message, cx),
                }
            })
            .ok();
        })
        .detach();
    }
}
