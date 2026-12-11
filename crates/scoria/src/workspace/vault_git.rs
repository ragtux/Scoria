use scoria_git::{auto_sync_interval, Operation, Outcome};

impl super::Workspace {
    pub(super) fn start_git_timer(
        &mut self,
        root: std::path::PathBuf,
        cx: &mut gpui::Context<Self>,
    ) {
        self.git_timer = Some(cx.spawn(async move |this, cx| {
            let Some(interval) = cx
                .background_executor()
                .spawn(async move { auto_sync_interval(&root) })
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
                    Ok(Outcome::Status(text)) => {
                        cx.write_to_clipboard(gpui::ClipboardItem::new_string(text));
                        ws.report("Git status copied", cx);
                    }
                    Ok(Outcome::Diff { staged, unstaged }) => {
                        let diff = [("Staged", staged), ("Unstaged", unstaged)]
                            .into_iter()
                            .filter(|(_, text)| !text.is_empty())
                            .map(|(label, text)| format!("{label}\n{text}"))
                            .collect::<Vec<_>>()
                            .join("\n");
                        if diff.is_empty() {
                            ws.report("No staged or unstaged diff", cx);
                        } else {
                            cx.write_to_clipboard(gpui::ClipboardItem::new_string(diff));
                            ws.report("Git diff copied", cx);
                        }
                    }
                    Ok(Outcome::Committed(true)) => ws.report("Vault committed", cx),
                    Ok(Outcome::Committed(false)) => ws.report("No Git changes to commit", cx),
                    Ok(Outcome::Pulled) => ws.report("Git pull complete", cx),
                    Ok(Outcome::Pushed) => ws.report("Git push complete", cx),
                    Ok(Outcome::Synced) => ws.report("Vault synchronized", cx),
                    Err(message) => ws.report(message, cx),
                }
            })
            .ok();
        })
        .detach();
    }
}
