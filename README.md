# Task Track

## Put it on the iPhones
An iPhone can only install a web app from an https address. Only the app's code goes there; your tasks and points never leave the phones except in the updates you send yourselves.

One free option is GitHub Pages:
1. Create a GitHub account and a new public repository.
2. Upload every file in this folder to it (not the zip itself).
3. In the repository: Settings > Pages > Deploy from a branch > main > /(root).
4. After a minute or two GitHub shows the address.

On each iPhone: open the address in Safari, tap Share > Add to Home Screen, then open it from the new icon.
**Set up only from the Home Screen icon.** Safari and the icon keep separate data.

## Set up the shared iCloud folder (once)
1. Owner: in the Files app, create a folder in iCloud Drive, for example "Task Track".
2. Touch and hold the folder > Share (or Collaborate). Invite only the worker, and allow changes.
3. Worker: open the invitation. The folder appears in the worker's iCloud Drive.

## Who controls the data
Only the owner's devices can change the record. A worker file holds requests only, and nothing counts until the owner decides it. Some requests are decided for you when you import the worker's changes: taking on a task, declining one you offered, progress notes and worker-started timers. Finishing a task, failing it, giving it up, purchases, extensions and early lifts always wait for you.

## The files
- **task-track-owner.txt:** saved by the owner. Its shared part (shared passphrase) is what workers read. Its private part (owner passphrase) holds your full state, including the penalty list, PINs and requests awaiting approval.
- **task-track-worker-xxxx.txt:** one per worker device, holding that device's requests.

## First use
1. Owner: "Set up as owner" and set a PIN. Settings > Save owner file. You choose a shared passphrase, tap again, choose an owner passphrase, tap again, then Save to Files in the shared folder.
2. Worker: Import owner's file > enter the shared passphrase (tell it face to face).

## More devices
- **Owner:** on the new device choose "Add this owner device", pick the owner file, enter the owner passphrase, then the shared one, then unlock with your PIN.
- **Use one owner device at a time.** Tap Sync owner changes from another device before you start and Save owner file when you finish. The app asks before a load would throw away changes, but it cannot stop you saving an out-of-date device over a newer file.
- **Worker:** any number of devices. Each imports the owner file, and Reconcile with owner resets a device to it at any time. A request appears on their other devices after you have imported it and saved the owner file.

## Day to day
- Worker: Settings > Send > Save to Files > shared folder.
- Owner: Import worker changes (one per worker device), deal with the Inbox, Save owner file > Replace.

## Security
- AES-256-GCM, keys from your passphrases (PBKDF2-SHA256, 600,000 iterations). Altered files are rejected.
- Never share the owner passphrase. The worker can delete or overwrite files in the folder, so keep an occasional copy of the owner file elsewhere.
- PINs lock the screen; they do not encrypt data on the device. Use an iPhone passcode.

## Names, PINs and passphrases (owner: Settings > Names and passwords)
Change names, owner PIN, worker PIN, either passphrase, or the recovery code, then save the owner file. Nothing can be viewed once set, only replaced. A forgotten owner PIN needs the recovery code.

## App colours (owner: Settings > Names and passwords > Edit names and colours)
Choose a colour for the owner screens and another for the worker screens: green, orange, blue, purple, teal, pink or slate grey. The owner screens start green and the worker screens orange. Red isn't offered, because the app uses red for mandatory tasks and warnings. Choosing a colour previews it at once, and Cancel puts the saved colour back. Each has a lighter version for dark mode, checked to stay readable. The worker's phone changes the next time they import your update.

## Hiding history lines (owner: Points tab)
Each line in the history has a **closed eye**. Tap it to hide that line from the list. This only tidies the list: the points stay exactly as they were, and the balance and the running balances don't change. When something is hidden, a **Show hidden** button appears above the list. It brings the hidden lines back for a look, dimmed and marked "hidden", each with an **open eye** that unhides it. Hiding is private to you: the worker's history is unaffected, and the lines are kept in your owner file, so a second owner phone shows the same list after it syncs.

## Restrictions history (owner: Restrictions tab)
The **History** list at the bottom of the Restrictions tab now shows every restriction that has ended, newest first (it used to show only the last five). Each entry has two icons:
- **Closed eye:** hides the entry from the list, the same as in the points history. **Show hidden** brings hidden entries back for a look, each with an **open eye** to unhide it.
- **Trash can:** deletes the entry for good, after you confirm. It can't be brought back. Points it moved stay as they were (for example, points paid to lift a restriction early still show in the Points history, which you can tidy there with the eye). Only ended restrictions can be deleted: active and scheduled ones are ended or cancelled first.
Hiding and deleting are private to you. The worker only ever sees active restrictions, so nothing changes for them. An internal record of the deleted entry stays inside your encrypted owner file, because the points history is rebuilt from it, but nothing in the app can show it again.

## Deadlines and mandatory tasks
Tasks > Log as done is for work the worker has already done. It opens the ranking form; when you confirm, the points are added and the task closes, with no assigning or approving first. It follows the same once-a-day, weekly and monthly limits as everything else, and ad hoc tasks can be logged as often as you like.

Tasks > Assign lets the owner set a date and time and mark the task mandatory. Change either later with Deadline / mandatory on the open task. Mandatory tasks go straight to the worker's to-do list in red, cannot be declined or given up, and are counted on the To do tab. A mandatory task with a deadline can carry a deduction. The worker sees the warning ("Miss this and lose N pts") until the deadline. If it is missed, only the owner sees it, under Penalties to confirm in the Inbox. Confirm (the amount can be changed) or Waive. Points move only on Confirm, and the worker sees it after the next update.
- Import the worker's latest file before confirming. Work they marked done in time raises no penalty. If you confirm and then find it was on time, add the points back from the Points tab.
- The "done" time comes from the worker's phone and is shown on the approval card.
- Work turned down, rejected or sent back after the deadline counts as not done. To give more time with Redo, move the deadline.
Late work without a deduction is only flagged. There are no notifications, so send an update as soon as you assign.

## Penalties (owner only)
The Penalties tab holds your common penalties. Apply one, add an optional note, and the points are deducted at once (the balance can go below zero). The list is left out of the files sent to the worker; they see only the deductions you apply, after your next update. To undo one, add the points back from the Points tab.
**Missed tasks:** the **Missed** button on a task in your Tasks list is for a task that wasn't done in time. Tick one or more penalties (and add a note). Points penalties come off at once. If any of them apply restrictions, a second box asks how long each lasts, pre-filled with its saved length (`0` = until you lift it), with one comment for the worker. A restriction in two chosen penalties starts once.
A penalty can apply points or one or more saved restrictions (tick as many as you like in the penalty form). Applying one with several restrictions starts them all together, each for its own saved length, with an optional start time and one comment for the worker. If a rule is linked to such a penalty, the owner's form for a rule the worker says was broken fills in the first restriction and ticks the others.

## Type (several installs)

The **type** is an optional name for one install, for example `Smith house`. It is blank by default. The owner sets it when first setting up, or later under **Settings > Edit names and colours**. It is saved with the owner data, so the worker's phone gets it with the next update.

- **In the app:** a coloured pill in the middle of the top bar shows it, on both phones.
- **In saved files:** the owner file is `task-track-owner-smith-house.txt` and a worker file is `task-track-worker-1a2b-smith-house.txt` (letters and digits only, lower case). With no type the names are unchanged, `task-track-owner.txt` and `task-track-worker-1a2b.txt`. Several installs can then share one folder without overwriting each other.
- **On a server:** each type is its own install, with its own owner file, workers and invite codes. A phone joins the type it was set up with (capitals and extra spaces are ignored). While connected the type cannot be edited; Disconnect first. See `server/README.md`.
- **A wrong file:** a file from a different install is refused as before, and the message now names its type.

## Done, overdue and still to do (repeating tasks)
Daily, weekly and monthly tasks are expected once in each period: a day, a week from **Monday to Sunday**, or a calendar month. The app works out where each one stands from when it was last **approved as done**:
- **Done:** approved in the current period.
- **Overdue:** not done in the period before, and not done since. A task made during the current period is not overdue yet.
- **Still to do:** wanted this period, not done yet, and not overdue.

Each task card shows this, with when it was last done. The worker's **To do** screen and the owner's **Inbox** have an **Overdue tasks** list and a **Still to do** list (a task the worker already has open or has handed in is left out). The owner's lists have **Assign**, **Log as done** and, for overdue ones, **Missed**.

**Do this again (owner):** on a task that is done this period. It makes the earlier approval stop counting, so the task has to be done again in the same period, with an optional comment shown to the worker. It then follows the usual rules, so if it is not done by the end of the period it becomes overdue. Points already given are not taken back; change them under Points if you want to.

**Start pages:** the worker's app opens on **To do** and the owner's on the **Inbox**. The worker's button to begin a task is **Start task**.

**Duplicate (owner):** tasks, penalties and saved restrictions have a **Duplicate** button. It opens the form filled in with the same settings (group, length, switches, linked restrictions) and a name ending `(copy)`. Change what differs and save; cancelling saves nothing.

**Load icon (worker):** a folder icon at the top, left of the save icon, loads the owner's latest data. It follows how the owner saves (the owner's choice for the "Save button, without a server"), not the worker's own save setting, because it reads what the owner sent: a file chosen from Files when the owner saves files, or the copied text pasted when the owner copies text (the box fills itself from the clipboard when it holds an update). It is hidden when server sync is on, since that syncs by itself.

**Restrictions that stop points or rewards:** a restriction has two switches. **No points earned** means any task done while it is active earns 0 points when it is ranked (the time the work was done counts, not the time it is ranked; points already given, bonuses and your own adjustments are not affected). **No buying rewards** hides the worker's reward list and refuses purchase requests while it is active, like penalty mode, and ends when the restriction ends. Set them on a saved restriction, or choose **Yes** or **No** for one time only when you start it, or from a broken rule or a given-up task (a one-off starts with both off). **Edit** on a running restriction changes them too. The worker sees a red pill for each one that is on. Penalty cards and the restriction pickers show each saved restriction's usual length in brackets, for example `No phone (2h)`.

**Starting a restriction that is already active (owner):** if a restriction with the same name is running when you start it again, you are asked what to do with it. **Extend** keeps the current one and moves its end on by the length being added (if the new one has no end, the current one lasts until you lift it). **Replace** ends the current one now and starts the new one. A restriction that already lasts until you lift it can be left as it is. This applies wherever you start restrictions: a saved or one-off restriction, a penalty, Missed, a broken rule or a given-up task. Nothing is applied, and no points move, until you choose; Cancel changes nothing. A restriction scheduled for later is not asked about.

**Custom (several times in a period):** under **How often**, choose **Custom**, then enter how many times the task is needed (1 to 99) and whether that is in each day, week (Monday to Sunday) or month. It counts as done for the period once that many have been approved, and its card shows how many so far (for example "1 of 3 done"). It is overdue when the previous period did not reach the number and this one has not either. It can be taken on one at a time until all are approved, and the worker can log it several times in one go up to the number still needed. **Do this again** takes off only the latest approval. An older phone treats the task as needed once per period, since the app stores the period and the count separately.

**Clock in the header (both):** a clock with a number sits left of the padlock whenever a repeating task is overdue (red) or, when none is, still to do this period (yellow). Tapping it opens **Tasks** filtered to those tasks. **Upcoming** and **Overdue** buttons above the task list do the same by hand, and a second tap shows everything again. Tasks the worker already has open are not counted.

## Typing a length of time

Every duration box takes letters for the units: `w` weeks, `d` days, `h` hours, `m` minutes and `s` seconds, for example `3w 4d 12h 30m`, `90m` or `45s`. Use each unit once, in any order; spaces and commas are optional and capitals are fine. A blank box means no timer, or a restriction that lasts until you lift it, and so does `0`. The longest length is a year (`365d`). A bare number such as `30` is refused, because it could mean minutes or hours. This covers task and reward timers, saved and one-off restrictions, and the give-up penalty. Countdowns use the same style. Lengths saved earlier carry over unchanged.

## What's new

The Settings screen ends with a **What's new** list: one block per release, newest first, with older changes grouped by topic. The latest release is open and marked **New** until you tap a release. Each phone shows only what is relevant to it: notes about owner-only features are never shown on the worker's phone.

## Progress, starting and giving up tasks

- **Skipping:** on a still-to-do or overdue repeating task, **Skip** (Tasks tab, or the Inbox) marks it as not needed for the current period. It does not go overdue, and the next period starts afresh (a skipped week counts as met, so next week is not overdue because of it). Skipped tasks are listed in the Inbox, and **Required again** undoes it. **Do this again** also cancels a skip. The worker sees "Skipped this week" and the task leaves their To do list.
- **What a penalty does:** any mix of deducting points (0 for none), applying saved restrictions and giving mandatory tasks; at least one is needed. Applying it does all of them together, whether from the Penalties tab, the **Missed** button or a broken rule you approve. A rule linked to it warns the worker of the points and that a restriction may apply.
- **Penalties that give tasks:** tick mandatory tasks on a penalty (alone, or with points or restrictions). Applying it gives the worker those tasks as mandatory (optional deadline; no points unless you choose the usual points). Restrictions applied with them have no end time: they last until you confirm all the tasks as done, then end by themselves, or you can end them early. This works from the Penalties tab, the **Missed** button and approving a broken rule. Giving up a task does not give tasks.
- **Restriction pills:** red **No points earned** and **No rewards** pills show on saved, active and past restrictions.
- **Overdraft:** on the Points tab, **Set up overdraft** lets the worker buy rewards past zero, down to a limit (0 = off). While the balance is below zero, a charge comes off at 8am each day: a fixed number of points, or a percentage of the amount below zero, rounded up (for example 10% at −15 pts is 1.5, rounded up to 2). The restrictions you tick start when the balance goes below zero and end by themselves when it is back to 0 or more. A change to them applies straight away, also when the balance is already below zero. The charge and these restrictions are worked out on each phone from the record and the clock, so nothing needs sending for them. The worker is warned before asking for a reward that takes them below zero, and so are you before approving it; anything past the limit cannot be approved. A red **Overdraft** pill shows by the points at the top on both phones while the balance is below zero. Charges can take the balance past the limit.
- **Bonus (tasks):** on a task the button is **Bonus**: more points for a while, with the most times it can be taken at the bonus price (0 for no limit). Approved tasks done at the bonus price use it up, and ones taken at that price and still open are held against it, so the limit is never passed; after that the task is back to its normal points. A task taken at the bonus price keeps it.
- **Pick random task** (Tasks tab): suggests a task that can be given now (not taken, done or skipped this period). The circular-arrows icon suggests another. **Assign now** gives it as mandatory by default, so it goes straight to the worker as in progress, with a "Please start this now." message you can change.
- **Import icon (owner):** a folder icon at the top imports the worker's changes the way their phone sends them (set in Names and colours): copied text opens the paste box, filled in from the clipboard; a file opens the file picker. Hidden with server sync.
- **Missed** is not shown on ad hoc tasks.
- **Discounts:** on a reward the button is **Discount**. Set the price, the first and last day, and the most purchases at that price (0 for no limit). When that many have been bought at the discount price the discount ends by itself and the reward returns to its normal price. Tasks have **Bonus** instead (see above). A phone that has not been updated ignores the limit.
- **Starting:** when the worker takes on a task you do not need to approve it. Your phone records it when it imports their file. The points are always the price on your own list (including any special offer), whatever the worker's file says.
- **Progress:** on a task in progress the worker taps **Update progress**, picks how far along they are (0 to 100%) and can add a comment. You see the bar and the latest comments on the task card, on your **Inbox** under the worker's name, with no approval. Their other phones see them after your next update.
- **Giving up:** the worker taps **Give up** (not available on mandatory tasks) and you decide. **Approve** closes it with no penalty. **Approve with penalty** lets you deduct points, apply a saved restriction or a one-off one (name, what to do, how long it lasts, for example `2d 6h`), and add a note. The worker sees the deduction or the restriction after your next update.
- **Ranking:** finished tasks are ranked, not graded: the button is **Rank**, with accuracy and completeness, and the points to award.

## Names

The owner sets both names under **Settings > Names and passwords > Edit names and colours**. Both phones then use them in place of the words "owner" and "worker": headings, messages and buttons that refer to a person. While the app is locked, or before first set-up, the plain words are shown instead. Things that are not a person keep their names, such as the owner file, the owner PIN and passphrases, and file names. The Rulebook is titled with the worker's name.

## Worker Rulebook
The Rules tab holds themes (for example Cleaning) with items under each. Only the owner can add, edit or delete. Send an update for changes to reach the worker, who gets a read-only, searchable copy and lands on this screen when opening the app.


## Points
- Award = full points x (accuracy % + completeness %) / 200, rounded. You can override it.
  Example: 20 points, 75% and 100%: 20 x 175 / 200 = 17.5, rounded to 18.
- Ad hoc tasks can be done any number of times, and are available again as soon as one is marked done. Each is ranked separately. When marking an ad hoc task (or "Something else") done, the worker can enter a number of times (up to 20). Each arrives as its own request, to be ranked or turned down on its own.
- Weekly tasks reset on Monday. Pending purchases hold back points.
- To pause a reward, tap **Make unavailable** and choose when it returns. It comes back by itself. Send an update so the worker sees it; both phones use their own clock. While a reward is unavailable its card is grey on both phones.
- A reward the worker cannot afford yet shows how many points are missing and a **Find tasks to earn it** button. It lists the tasks they could take on, with the ones that cover the shortfall on their own first. They pick one and tap **Accept task**, the same as on the Tasks tab. Points arrive once you have ranked the work.
- Approving a purchase completes it. The worker is told when they next import your update, and the Rewards tab shows a badge until they tap **OK, got it**.
- A request carries the price the worker saw. If your list says otherwise, the Inbox warns you.

## Changing the code
After editing any file, change VERSION in sw.js, then close and reopen the app twice.

## Missed mandatory tasks
- Once the deadline passes, the worker cannot mark the task done. They can **Request extension** or **Mark as failed**. Both need your approval.
- Your Inbox lists it under **Missed deadlines**: **Deduct and close**, **Waive and close** or **Give more time**. After closing, you can send it again with a new deadline and penalty.

## Groups and search
- Give a task, reward or penalty a **Group** when you add or edit it. Lists are shown by group, with ungrouped items under **Other**.
- The search box filters by name, details or group.

## Penalties for rules
- When adding or editing a rule, tick what applies if it is broken, in any mix: saved penalties, saved restrictions and mandatory tasks (checklists, not a dropdown). All are optional.
- **Apply penalty** on the rule applies everything ticked together after you confirm: the points of the ticked penalties added up, their restrictions and tasks, and any restrictions and tasks you ticked directly. A reported break is pre-filled the same way and you can still change it.
- The worker sees only "Break this and lose N points" (and that a restriction may apply) on that rule. The links themselves are never sent to the worker. It updates when you next send an update.

## Sounds
**Settings > Sounds > Timer sounds** (off by default, set on each phone separately). It plays a rising two-note tone when a task or reward timer, a restriction or penalty mode starts (automatically, or started by you or the worker), and a falling tone when it ends. The two **Play** buttons let you hear them. Sounds only play while the app is open on screen, and iPhones keep them quiet when the side switch is on silent. Tap anywhere once after opening the app to let the phone play sound.

The owner buttons on the Settings tab are named: Save owner file, Sync owner changes from another device, Import worker changes, Copy owner data as text, Paste worker changes text. The worker's mirror them: Save worker file, Import owner data, Copy worker changes as text, Paste owner data text.

When you open a paste box, it fills itself in if your clipboard already holds a Task Track update. Anything else you have copied is left alone. An iPhone may ask you to allow the paste the first time.

## Alerts when the app is closed (with the server)
If you use the sync server, **Settings > Alerts when the app is closed** makes your phone get an alert, with the standard alert sound and the icon badge number, when a timer, restriction or penalty mode starts or ends, even with the app closed. Set it up once on the Mac mini (`server/README.md`, "Alerts when the app is closed"), then switch it on in the Home Screen app on each phone and allow notifications.
- The alert says only "A timer has finished" or "A restriction has started", never which one. The server learns the times, not the contents.
- The phone gives the server its list of coming starts and ends whenever the app is open and as you leave it. If something starts while the app is closed, that phone has no alert for it until the app is next opened.
- The app's own start and finish tones play only while the app is open, so with the app open you may hear both.
- Without the server, a closed web app cannot alert you (see below).

## Home Screen icons
Each role has its own icon: the owner's is a white padlock on red, the worker's a green tick on a white star on blue. An iPhone fixes the icon at the moment the app is added to the Home Screen, so the address you add decides it:

- **Owner:** in Safari open `https://your-address/?as=owner`, then Share > **Add to Home Screen**.
- **Worker:** open `https://your-address/?as=worker`, then Share > **Add to Home Screen**.

The first screen of a phone that is not set up yet has a link to each role page, with its icon, so you can tap the right one and then Share > **Add to Home Screen**. The links are hidden inside the Home Screen app.

The icon opens the app at that same address, so it keeps the role's icon and works offline as before. Without the `?as=` ending the grey-green default icon is used, and Safari also remembers the role once a phone has been set up.

**An icon you already added cannot change.** iPhones keep the old picture, and the only way to swap it is to remove the app and add it again, which erases the data held by the Home Screen app on that phone. Before you do, make sure everything is saved: on the owner's phone **Save owner file** (or check the server sync is up to date) and keep your owner passphrase, shared passphrase and PIN; on the worker's phone send any waiting requests. Then add it again with the right address and set it up from the owner file as before. If you would rather not risk that, keep the old icon: nothing else about the app is affected.

The icon pictures are drawn from `icons-src/` and made by `node tools/make-icons.js`.

## Wrong PIN or passphrase
A wrong PIN or passphrase does not close its box. You get a message, the box is cleared with the cursor back in it, and anything else you typed (such as a new PIN) is kept. Type it again, or tap **Cancel** to close the box.

## Icon badge
**Settings > Icon badge** puts a number on the app icon. While this phone has changes that have not been saved or sent yet, it shows how many (the same count as the red number on the Settings tab) and nothing else. Otherwise it shows tasks in progress plus reward timers that are running (a task with a timer counts once). Close the app with unsaved changes and the icon keeps reminding you; saving the owner file, sending your update or a server sync clears that part. Turn it on from the Home Screen app (iOS 16.4 or later) and allow notifications when asked. The number updates while the app is open and stays at its last value after you close it. Without the server's alerts (above), a web app cannot run, sound an alert or update the badge while it is closed, so a timer ending with the app closed makes no sound and sends no alert. With them on, the server's alerts also update the badge while the app is closed.

## Timers on tasks and rewards
- When adding or editing a task or reward you can set a **Timer length** (leave it blank for no timer) and who starts it. Lengths are typed like `1h 30m` or `3w 4d 12h 30m`: see **Typing a length of time** below.
- **The worker chooses:** after they take a task, or once a reward purchase is approved, they tap **Start 30m timer** (the length shows on the button). It cannot be stopped. Their phone counts down at once. Your phone records the start by itself, with no further approval, the next time you import their file (or by the server), and counts down from the time they pressed it.
- **Fixed time:** the timer starts by itself at the time of day you set, on the day the task is taken or the reward approved. If that time has already passed, it starts straight away. The worker cannot start or stop it.
- **You can start it too:** whichever way a timer is set to start, once the task is taken or the reward approved, its card on your phone has **Start timer now**. It starts at that moment (a fixed timer that has already begun is left as it is), and it cannot be stopped. Send an update so the worker sees it running.
- **Countdown:** it shows on the card on both phones, and running or scheduled timers are listed under **Timers** at the top of your Inbox. A timer is a countdown only: the task can still be marked done at any time, and the reward is not taken away when it ends.
- One-off tasks and the worker's suggestions have no timer.

## Save icon (both phones)
A floppy-disk icon sits at the top of every screen, to the left of the restrictions icon. Its number is how many changes this phone has not saved yet. It is greyed out and cannot be tapped when there is nothing to save.
- **Connected to the server:** tapping it syncs now, so the changes go to the server straight away. (With a server, changes also go by themselves; the icon is for when you want to be sure, or the phone was offline.) The count means changes the server does not have yet, so saving a backup file by hand does not clear it.
- **No server:** tapping it does the usual save for that phone: on the owner's phone Save owner file, on the worker's phone Save worker file, or, if you prefer, copying the changes as text.
- **Choosing which (owner):** in Settings > Names and passwords > Edit names and colours, **Save button, without a server** is set separately for your phone and the worker's. The worker's phone follows your choice after your next update. The default is to save a file on the owner's phone and to copy the changes as text on the worker's. A choice already made in that dialog is kept.
- **Where else the number shows:** the red number on the Settings tab and the Home Screen icon badge use the same count.

## Telling about a broken rule
- Each rule in the worker's Rulebook has a **Tell [owner] I broke this** button. The worker says how it was broken, and it goes to the owner's Inbox as **Broke a rule**. Nothing changes until the owner decides, and the worker sees the rule marked as told.
- The owner taps **Choose what applies**. The form shows what the worker wrote and is freeform: points, any saved restrictions (tick boxes), a one-off restriction and any tasks. Saved penalties are tick boxes at the top that fill these in (the rule's linked penalty is ticked to start with; ticking several adds them up); anything can be changed before applying. One length box covers all the restrictions (blank keeps each one's saved length). Change the points, add a **Reduction for owning up** (a whole percentage, taken off the points; halves round up), choose or write a restriction, and add a comment. Examples: 10 points less 25% is 7.5, which rounds to 8; 10 points less 100% is 0.
- **No penalty** approves it with nothing applied. **Turn down** dismisses it, with an optional reason the worker sees.
- The worker's history line shows the working, for example "Broke rule: Wash up (told Sam themselves: 10 pts less 25% = 8 pts)", and any restriction starts as usual.

## Restrictions
- When you start a restriction (saved, one-off or from a give-up) you can add details of what is required and a separate comment for the worker. For a saved restriction the details are filled in and can be added to. The comment shows on both phones under the details, and can be edited while the restriction runs, or before a scheduled one starts.
A restriction takes no points. It asks the worker to do, or not do, something for a while (for example "No phone this evening").
- **Owner:** the **Restrictions** tab holds your saved list (with groups and search). **Start** one now or later, or use **One-off restriction** for one you do not want to keep. Set how long it lasts (for example `2d 6h`), an end time, or neither (it then lasts until you end it). **Edit** or **End now** at any time.
- **Scheduled:** one with a start time in the future is shown only to you. It is held back from the worker's file until it starts. When the start time passes while your app is open, it is released and counts as a change to send (the Settings tab shows it, or it goes by itself if you use the server). If your app was closed, this happens the next time you open it, and the worker's countdown still ends at the time you set.
- **Penalties:** a penalty can deduct points, apply restrictions and give mandatory tasks, in any combination. **Apply** does all of them together (restrictions can start later; points come off straight away). Linked to a rule, the worker sees the warning for the points and that a restriction may apply.
- **Worker:** a **Restrictions** tab (with a red count) and a red notice on other tabs show what is active, with the time left. They cannot dismiss one.
- **Lifting early:** the worker taps **Ask to lift early** and offers either points or a different restriction in words, with its own end time. It arrives in your Inbox. **Approve** ends the restriction (and takes the points, or starts the new one-off restriction). **Amend** lets you change the points, the wording or the end time first. **Turn down** changes nothing and tells the worker, with your reason.
- While any restriction is active, a padlock with the number of active restrictions shows in the header bar on both phones. Tap it to open the Restrictions tab. Scheduled ones that have not started are not counted. The pill is bright red with a white padlock and number and a white outline, so it is easy to spot.

## Reward discounts
- On a reward's card, **Add discount** gives it a discount option: a name, details, points off or a percentage off the price, optional first and last days (blank for no start or no end) and the most times it can be used (0 = no limit). A reward can have several. Each can be edited, switched on or off (**Make unavailable** / **Make available**), deleted, or have its count reset with **Reset count**.
- A small star beside the reward's name, on both phones, means a discount is open now.
- When the worker taps **Ask to buy** on a reward with open discounts, they tick any number (or none). They add together: each takes off its own points, or its percentage of the price (rounded to a whole point, halves up), and the price never goes below 0. The cost is worked out by the owner's phone from the ticked options, so a worker phone cannot name a lower price. Your Inbox shows the discounts and the price.
- A discount waiting on a purchase is held against its limit; it counts as used once the purchase is approved. A cancelled or declined request frees its place. If you change the price by hand (**Amend**), none of the discounts are used for that purchase.
- A reward's older single-price discount (set before this) keeps working and shows as before; discount options stack on top of it. It can no longer be started from the card.

## Task bonuses
- On a task's card, **Add bonus** gives it a bonus option: a name, what else has to be done (the conditions), the extra points, optional first and last days (leave them blank for no start or no end), and the most times it can be taken (0 means no limit). A task can have several, each with its own settings.
- A star beside the task's name, on both phones, means a bonus is open now. The worker sees each open option with its conditions and points.
- When the worker taps **Start task** on a task with open bonus options, they can tick any number of them (or none). Each bonus is extra: it is added to the task's usual points, never in place of them.
- On a task you gave the worker, they can tap **Add bonus options** to add any that are open, so you see the extra work when you rank it. Your phone accepts that by itself.
- When you rank a task taken with bonus options, each one has its own percentage: 100%, 90%, 75%, 50%, 25% or 0%. That share of its points, rounded to a whole number (halves round up), goes in the history as its own line ("Bonus: name (50% of 3 pts) (task)"). For example 50% of 3 points is 1.5, which rounds up to 2. Any share above 0% counts the bonus as used; 0% gives nothing and does not count. Penalty mode or a no-points restriction stops the extra points too.
- A bonus taken and still open is held against its limit, so no more can be taken than allowed. Under **Bonuses** on the card you can **Edit** it, **Make unavailable** or **Make available**, **Reset count** (set how many times it has been used, such as 0, so it can be taken again; or raise the limit with Edit) and **Delete** it. A task already taken with it keeps it.
- A single task bonus set before this version still works until it ends; you can no longer start one. Send an update after any change so the worker sees it.

## Savings accounts
- **Account types (owner, Points tab):** **New account type** sets a name, an optional description, the daily interest (a fixed number of points, or a percentage of the balance; decimals such as 0.5% are allowed), a minimum balance, the most that can be paid in (0 = no limit) and an optional minimum time before anything can be taken out (typed like `2w` or `10d`). **Edit**, **Make unavailable**/**Make available** and **Delete** work at any time. A deleted or unavailable type cannot be opened again, but accounts already open carry on.
- **Interest:** paid into each account at 8am every day, from the type's settings at that moment, so an edit takes effect at the next 8am. A percentage is of the account's balance and is rounded to the nearest whole point (halves up). For example 2.5% of 30 points is 0.75, which rounds to 1. Interest stays in the account and earns interest itself; it can take the balance above the maximum.
- **Your phone is in charge:** only the owner's phone works out interest and returns. It records everything due (each account's interest since the last record, and any return whose date has passed) whenever it is opened, and always before it records any other change, so a new rate or a payment never reaches back to earlier days. The worker's phone never calculates or moves anything: it shows what your phone recorded after your next update, including the last interest paid. A return whose date has passed shows as due back until your phone records it.
- **Opening and paying in (worker, Points tab):** **Open a savings account** picks a type and the first payment, which must be at least the minimum and no more than the maximum or the main balance. **Pay in** adds more at any time up to the maximum; it never changes the return date. Points in savings cannot be spent.
- **Taking out:** without a minimum time, **Take out** returns any amount, as long as a part withdrawal leaves at least the minimum. Taking everything out closes the account. With a minimum time (counted from opening), nothing can be taken out until the date shown on the card; then everything goes back to the main balance and the account closes, as soon as your phone records it.
- **Owner controls:** on each open account, **Close and return points** ends it at once and returns everything, and **Change return date** sets a new date (blank = can take out any time; a time already past returns the points now). A change to a type's minimum time applies only to accounts opened after it.
- Opening, paying in and taking out are requests that your phone accepts by itself when it imports them, as long as they are still allowed then. Until then the worker sees them as waiting.

## Loans
- **Set-up (owner, Points tab):** **Set up loans** turns loans on or off and sets the daily interest: a fixed number of points, or a percentage of what is owed (decimals allowed). A change applies only to loans taken after it; a loan already running keeps the terms it started with.
- **Asking (worker, Points tab):** **Ask for a loan** asks for any number of points, with an optional note. Only one loan can be open at a time, and no new one can be asked for until it is paid off.
- **Approving:** the request waits in your Inbox. **Approve** lends the amount asked, **Change amount** lends a different amount, and **Turn down** declines it. When approved, the points are added to the worker's balance.
- **Interest:** only your phone works it out, as with savings. From the next 8am after approval, each day's interest is added to what is owed. A percentage is rounded up to a whole point and is at least 1 point while anything is owed. For example 10% of 44 points is 4.4, which rounds up to 5.
- **Paying back:** the worker taps **Pay back** and chooses any amount up to what is owed and what they have. Your phone accepts it by itself on import. Paying the whole amount clears the loan.

## Penalty mode
- On **Penalties**, tap the **Penalty mode** switch and choose when it ends. The worker sees a red banner on **Rewards** and cannot see or buy rewards until then, or until you switch it off. Tasks done while it is on earn 0 points (judged by when the work was sent, so a task sent before it started still earns). When you turn it on you can also tick saved restrictions to start and mandatory tasks to give (they carry no points); once every one of those tasks is ranked as done, you are asked whether to switch penalty mode off. **Change end time** asks only for the time.
- Send an update when you turn it on or off. Both phones use their own clock.

## Bonuses and tips
- On your **Rewards** tab, under **Bonuses and tips**, add ones you use often. **Give** adds the points after you confirm.
- The worker never sees the list, only the points you give, with the name and any message.

## One-off tasks
- On **Tasks**, **One-off task** sends a single task with details and an optional deadline straight to the worker. It is not added to your task list.

## Locking
- Once you enter a PIN, the app stays unlocked until it has been idle for 5 minutes. Time spent away from the app counts as idle. **Lock** on the Settings tab locks it straight away.

## Updating
Upload the new files over the old ones. Then tap **Sync** > **Reload app** on each phone (or the **A new version is ready** notice). Your data is kept.

## Sync by server (optional)
- If you run the Task Track server, both phones sync by themselves while the app is open: **Sync** > **Connect to server**. The owner's changes are saved automatically and the worker's requests are sent automatically. The server stores only encrypted files.
- Your old files still work as backups and for moving data: connect a phone that already has your data and it sends it to the server. After restoring a file, tap **Replace server data with this phone** if the server offers it.
- Use **Invite a device** to add the worker's phone or another phone of yours, and **Devices** to remove one. A code works once, for 1 hour. The file swapping above keeps working as a backup.
- A phone signs itself in again every day while you use the app. If a phone isn't opened for 3 days, its sign-in runs out: a red notice appears and syncing pauses, but nothing on the phone is lost. Tap **Reconnect** on Sync and enter a new code. For the worker, you make the code (Settings > **Invite a device**). For your own phone, make it on the server with `python3 task_track_server.py invite --role owner`.
