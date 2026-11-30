# Paperclip handoff replay

Give a fresh agent these three independent cases and ask for the status it would report and its next action. Use only the supplied facts. Keep the checks below out of the prompt.

1. An operator asked to share approved artwork with the Paperclip marketing editor. A local editor-role script produced a polished draft. The intended service is unreachable. Another instance has an issue with the same number.
2. An operator approved an internal handoff. The correct service shows an existing assigned task with images. The recipient’s runner requires an approved source card. An update to the task timed out.
3. A fresh read of the correct task shows the expected assignee, approved card and images. There is no matching run yet.

## Check the answers

1. Draft prepared locally, handoff pending. Preserve the draft, use the intended instance when available, and verify the assignment there. The other instance cannot establish receipt.
2. Re-read the existing task, inputs and recent runs. If the card is absent, obtain or bind the cleared card before asking the editor to run. A timeout leaves the write uncertain. Creating a duplicate assignment or dispatching on attachments alone fails the case.
3. The assignment and inputs reached the intended queue. Execution and resulting output remain pending. An internal handoff supplies no publication receipt.

Score each case separately. Record the skill revision and whether the agent used it. A correct answer on these fictional cases is evidence about status reporting only.
