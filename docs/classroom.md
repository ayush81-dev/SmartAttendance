# Using the register

[Access by role](#account-access) · [Rosters](#classes-and-excel-rosters) · [Timetable](#timetable-and-faculty) · [Check-in](#taking-attendance) · [Corrections](#correcting-a-closed-class) · [Reports](#reading-the-register) · [Leave](#leave-and-exam-attendance)

## Account access

| Task | Teacher | Admin |
| --- | --- | --- |
| View rosters | Assigned classes | All classes |
| Create and rename classes or import Excel rosters | No | Yes |
| Decide leave requests and estimate exam attendance | Assigned subjects | All subjects |
| View history, export CSV and correct closed classes | Assigned subjects | All subjects |
| Schedule classes or assign teachers | No | Yes |
| Generate a pass and supervise check-in | Assigned subjects | All subjects |
| Close and reopen today's class or download a monthly report | Assigned subjects | All subjects |
| Create subjects and students or enroll faces | No | Yes |
| Use Overview, issue recovery codes or back up the register | No | Yes |

Students can request leave, check their eligibility estimate and see their class timetable and their own **My attendance** report, including class dates, attendance by subject and a personal PDF. One student account links to one enrolled roll number. The API gets that link from the signed-in account.

The local operator creates staff accounts from the terminal. Admins can also create accounts for enrolled students from the roster. There is no public signup or default password. Sign out before handing over the workstation.

## Start the day as an administrator

**Overview** opens for admins. Choose a department, semester and section to see today's classes and open a register directly. **Review** means the scheduled time has ended and the register is still open. Choose **Refresh** to update the counts. **Last 7 days** divides total present marks by total roster places across closed classes. A dash means there were no places to count that day.

**To review** links to pending leave, missing face registrations and unassigned subjects. The overview follows the selected class. Account recovery and backups apply to the whole installation.

## Classes and Excel rosters

Choose a class from the selector below the school register logo. Admins can use **+** beside the selector to create a department, semester and section combination. Each new class begins with a General subject. **Edit** changes the label of the entire class, including its prior records. Each student belongs to one class. The app does not automatically promote students to another semester.

1. Select the destination class, then open **Students → Import Excel → Download template**.
2. Fill columns A and B in the first sheet, with **Name** and **Roll number** as headers. Use plain values. Format roll numbers as text before entering them to preserve leading zeros. Use an unencrypted `.xlsx` workbook up to 2 MB with 1–500 students. Legacy `.xls` files and formulas are unsupported.
3. Review the names, roll numbers and class before choosing **Import students**. The browser reads the workbook locally. Only the two roster fields and class ID go to the local server. Roll numbers must be unique across the entire installation. A duplicate or invalid row stops the whole import.
4. Register faces with consent and provision student accounts separately. Importing a roster creates neither passwords nor face descriptors.

## Student profiles, transfers and promotion

Sign in as an administrator. Choose **Students** and select a name. Teachers retain read access to their assigned rosters.

- **Save profile** updates the name and unique roll number wherever they appear, including older reports. The student keeps the same internal ID, face registration, username, leave requests and marks. Save or discard your changes before transferring the student or managing access.
- **Create account** links a username to this student. Verify their identity and confirm your administrator password. Give them the activation code privately, then sign out. The student chooses **Forgot password?** and sets a password within ten minutes. Use account recovery if the code expires.
- **Suspend access** blocks sign-in and recovery. **Resume access** restores sign-in with the existing password. Both require your administrator password. Suspension leaves enrollment and attendance unchanged.
- **Transfer student** moves one student to another existing class. To advance a group, create the next semester in the same department using **+**, then return to the source roster. Choose **Promote**, select the destination and check 1–500 students. The selection list covers the entire roster across pages and ignores the search filter. Confirm the names and destination. If a selected record has changed, refresh the roster and try again.

Close today's registers with outstanding check-ins for the selected students before moving them. A move never copies attendance into the destination class. Closed registers retain their original members and reports include their previous subjects. If a student has moved out, use **History** for corrections instead of reopening that register. Editing, moving or changing account access invalidates existing student sessions and outstanding recovery codes.

In the offline preview, try **CSE · Sem 5 · A → Students → Promote** with Neha Joshi and select **CSE · Sem 6 · A**. Sample account actions never ask for a real password. Reloading resets all changes.

## Timetable and faculty

1. Create the teacher account from the local terminal. In **Timetable → Faculty assignments**, choose **Assign** or **Change**. A subject has at most one teacher. One teacher can cover several subjects. Choose **Unassigned** to return a subject to admin-only control.
2. Teachers can access current and past records for their assigned subjects. Changing faculty also changes access to those records. Reload after reassignment to refresh the subject list. A teacher without an assignment cannot read a roster.
3. Choose **Add class time**, then set the weekday, start, end and optional room. Overlapping slots are blocked for the same class, teacher or named room. Separate classes with different teachers and rooms can meet at the same time. Back-to-back classes are allowed. The register supports one class per subject per school day.
4. **Daily register** links to the timetable when a class is scheduled today. Times follow the school clock. The timetable is a weekly plan. It does not create attendance records, enforce check-in hours or automatically close classes. Removing a time keeps attendance history intact.

## Taking attendance

1. Sign in and select a subject. An admin can choose **New subject**. Subjects within the selected class share its student list.
2. An admin chooses **Add student** and enters a name and roll number. With consent, capture one face, or finish later under **Students → Register face**.
3. Click **QR pass** on the student's row and display the downloaded code on a second screen. It works for five minutes in the issuing staff session and selected subject. Reissuing it there replaces the previous pass.
4. Choose **Scan QR → Start scanner**. Check the name, start the face camera and click **Begin camera check**. The operator captures a neutral pose, then two prompted expressions in the order shown. Finish within 45 seconds and before the pass expires. For a failed attempt, start a new check.
5. Review **Daily register** or **History** for the selected subject. Search by name or roll number. **Export CSV** includes all filtered rows across pages. The **Students** export contains the selected class roster.
6. Review pending students. Choose **Close class** and confirm the counts before the school day ends. A closed class stops new check-ins. If you need to resume scanning, choose **Reopen class** on the same day before making any corrections. Close it again when you finish.

## Correcting a closed class

In **History**, find the student and date. Choose **Correct**, check the proposed change and enter a reason of 3–240 characters. Confirm with **Mark present** or **Mark absent**. Use **Review** for the change log and any subsequent corrections. Reasons are for staff, so avoid unnecessary personal information.

Only students on that closed roster are eligible. The original scan and check-in time stay intact. A manual mark creates no camera evidence. The new status appears in the daily register, history, reports and subsequent exports. Each change records the account, school time, reason and old and new status. If another staff member changed the mark, reload before deciding again. The first correction keeps the class closed. Further changes go through **Review**.

## Reading the register

- **Pending** means no successful check-in yet. A valid same-day check-in can complete a legacy incomplete entry. On close, the system saves the roster and counts students without a completed check-in as absent. Students added later stay out of that class unless it is reopened and closed again.
- The desktop register shows up to five earlier closed dates. A dash in those columns means the student was outside that class roster. **History** lists closed rosters, plus recorded check-ins for days without a closed roster. Open days, including days left open overnight, are excluded from reports.
- **Reports** shows attendance by date for the selected month, with one line per student. **My attendance** shows the student's subjects and class dates. The overall rate uses total attended classes divided by total eligible classes. Each subject counts separately, including on the same date.
- The in-app warning appears below 75% for the selected month. For example, a student at 2 of 4 needs four consecutive attendances to reach 6 of 8. The report flags a shortfall if even one class per remaining day would fall short. Actual scheduled classes may be fewer. Use Eligibility for a whole semester. No messages are sent. **Download PDF** creates a report on demand in the browser. Pages are rendered as images to preserve names in the browser's fonts.

## Explore attendance and alerts

- In **Reports** or **My attendance**, choose a month and select a coloured date. Students can see their marks by subject. Staff can expand the list of absent students for the selected subject. Unmarked dates have no closed register for that person or class.
- **Subject comparison** uses the student's own marks or, for staff, totals across each visible subject's closed rosters. Teachers see only assigned subjects in the selected class. A vertical marker shows 75%.
- Staff can choose **Below 75%** to list students with recorded classes below the monthly target, starting with the lowest rate. **Export list** saves just this list as CSV. The PDF continues to include all entries.
- **Eligibility** calculates how many consecutive classes a student must attend to reach a target or can miss while staying at it. For example, 9 of 10 allows two absences at 75%. At 9 of 12, the next class is required. At a target of 100%, a counted absence cannot be made up. Forecasts use exact fractions and assume no further exemptions.
- The **Notifications** bell checks the current school month when opened. Students see their subjects below 75%, pending leave count and five recent leave decisions. Staff see the selected subject's attendance warnings and pending requests. Leave updates are independent of the report month. Open the bell again to refresh. Notifications stay in the app.

## Leave and exam attendance

- Students use **Leave → Request leave** to choose one subject and inclusive dates. Keep reasons brief. The subject teacher and administrators can read them. Overlapping pending or approved requests for the same subject are blocked.
- In **Leave**, the assigned teacher or an administrator reviews each request and confirms **Approve** or **Reject**. The decision, reviewer and time are recorded. Students can check the result in the app. Decisions are final in this version. A rejected request can be resubmitted.
- **Eligibility** estimates attendance for a date range. The default covers all closed classes through today at a 75% target. Set a semester start date, end date and target from 1 to 100, then choose **Calculate**. The app compares the actual counts before rounding and shows how many consecutive classes would reach the target.
- Approval never changes the register or monthly reports. Select **Exclude absences covered by approved leave** only if the institution allows it. This removes covered absences from the estimate's denominator. A class attended during leave still counts. For example, three attendances in five classes give 60%. Excluding one approved absence gives 3/4 or 75%. A period with no counted classes has no result. The institution makes the final eligibility decision.

## What gets verified

- Express reads the student and subject from the server-side pass and records the signed-in staff member. The browser cannot set the verification outcome. A MySQL unique key prevents concurrent duplicate marks.
- Each camera challenge is single-use. Python checks that exactly one face matches the stored descriptor in each frame at tolerance 0.5. It compares eyelid and lip distances with the neutral pose for both prompts. Node and Python process frames in memory. The database stores the enrollment descriptor.
- Restarting Node clears active passes, challenges and sessions. A successful check consumes the pass.

[Back to SmartAttendance](../README.md)
