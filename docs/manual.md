# Tally manual

Version 1.0.3, 22 December 2026. This manual uses Simplified Technical English (ASD-STE100).

## 1. General

Tally records the purchases of a household. It shows the money that is left for each day of the month.

Tally operates on a Synology NAS in Container Manager. You use it in the browser of a phone or a computer.

| Item | Value |
|---|---|
| Folder on the NAS | `/volume1/docker/tally` |
| Address on the home network | `http://<address of the NAS>:8381` |
| Address through Tailscale | `https://<name of the NAS>.<tailnet>.ts.net:8444` |
| Database | `data/tally.db` |
| Daily backups | `data/backups` |
| Installation report | `install.log` |

## 2. Installation

### 2.1 Before you start

- Make sure that Container Manager is installed on the NAS.
- Make sure that Tailscale is installed on the NAS.
- Make sure that HTTPS Certificates are on in the Tailscale admin console, on the DNS page.
- Make sure that the NAS has an internet connection.

### 2.2 Install Tally

1. Open Control Panel, then Task Scheduler.
2. Click Create, Scheduled Task, User-defined script.
3. Type `Tally install` as the name of the task.
4. Set the user to `root`.
5. Clear the Enabled check box. The task must not start automatically.
6. Open the Task Settings tab.
7. Copy the full text of `nas/install.sh` into the script field.
8. Click OK.
9. Select the task, then click Run.
10. Wait for approximately one minute.
11. Open `http://<address of the NAS>:8381` in the browser. If the setup page or the sign-in page shows, Tally is installed.

The script makes the folder `docker/tally` and writes the report `install.log` in it. The last line of the report must be `READY`.

To start with your own figures, put them in the line `START` of the script. This applies only to a new installation.

If the package `tally` on GitHub is not public, the script builds Tally from the source. Tally then operates correctly, but Watchtower cannot update it. To correct this, make the package public and run the task again.

If the last line starts with `STOPPED`, do the step that the line gives. Then run the task again.

If Kasboek 1.0.0 is on the NAS, the task copies its data to Tally and removes the old container. The old folder `kasboek` stays. Sign in with the same name and password. When the data in Tally is correct, you can delete the old folder and the old task.

### 2.3 Do the first setup

**CAUTION: DO THIS SETUP IMMEDIATELY AFTER THE INSTALLATION. THE FIRST PERSON WHO OPENS TALLY MAKES THE FIRST SIGN-IN.**

1. Open the Tailscale address in the browser.
2. Type your name and a password. The password must have 8 characters or more.
3. Examine the monthly budget. Change it if necessary.
4. If Tally shows start figures, keep the check mark to use them.
5. Tap Start.

### 2.4 Put Tally on the home screen

Use the Tailscale address. The address on the home network does not permit operation without a connection.

- Android, Firefox: open the menu, then tap Add to Home screen.
- iPhone, Safari: tap Share, then tap Add to Home Screen.

If Tailscale is limited to selected apps on Android, make sure that it includes Firefox.

### 2.5 Add a second person

1. Open Settings.
2. Tap Add a person.
3. Type the name and a password.
4. Select the language.
5. Tap Add a person.

## 3. Daily use

### 3.1 Read the overview

The large amount is the money that is left for each remaining day.

Tally calculates it as follows: (budget − total of the month) ÷ (days after today).

The strip below the amount shows the full budget. The filled parts are the money that you spent. Each open part is one remaining day.

When no days remain, or when you spent more than the budget, the large amount shows the difference from the budget.

Tap a category to see its purchases.

### 3.2 Add a purchase

1. Tap the plus button.
2. Type the amount.
3. Tap the category.
4. If the receipt has more products, tap Add another product. Do steps 2 and 3 again.
5. For a discount or a deposit that you get back, select Money back.
6. Change the date if necessary. The shop and the note are optional.
7. Tap Save.

If there is no connection, Tally keeps the purchase on the phone. It sends the purchase when you open the app with a connection. Tally does not count a purchase two times.

**CAUTION: DO NOT ERASE THE BROWSER DATA WHILE A PURCHASE WAITS FOR A CONNECTION. THE PURCHASE WILL BE LOST.**

### 3.3 Change or delete a purchase

1. Open Purchases.
2. Tap the purchase.
3. Change the data, then tap Save. To remove the purchase, tap Delete purchase.

### 3.4 Find a purchase

Type a word in the search field of Purchases. Tally searches shops, products, notes and categories in all months.

### 3.5 Compare months

Open Months. The red line shows the budget of each month. The table compares the month that you selected with the months before it.

### 3.6 Enter the totals of an earlier month

1. Open Months.
2. Tap Enter month totals.
3. Select the month and the year.
4. Type one amount for each category.
5. Tap Save.

Tally adds these totals to the separate purchases of that month.

## 4. Settings

- **Monthly budget:** a new budget applies from the current month. Earlier months keep their budget.
- **Include today:** when this is on, today is one of the remaining days.
- **Colour:** the colour puts a food category in the green, orange or red part of the balance.
- **Counts as a drink:** the category is part of the total for drinks, not of the total for food.
- **Monthly limit:** a maximum for one category. It does not change the total budget.
- **Carry what is left:** the remaining part of a limit goes to the next month. An amount above the limit does not.
- **Hide this category:** you cannot select the category for new purchases. Its old figures stay.

You can delete a category only if it has no purchases.

## 5. Maintenance

### 5.1 Install a new version

Watchtower downloads and installs new versions. To do this immediately, run the task `Tally install` again. The data stays in the folder `data`.

### 5.2 Restore a backup

Tally makes one backup each day and keeps the last 30.

1. Stop the container `tally` in Container Manager.
2. Open the folder `data`.
3. Move `tally.db`, `tally.db-wal` and `tally.db-shm` to a different folder. The last two files are not always there.
4. Copy the applicable file from `data/backups` to `data`.
5. Change the name of the copy to `tally.db`.
6. Run the task `Tally install` again. The task sets the correct file permissions and starts the container.

The backups are on the same NAS as the data. Include the folder `docker/tally/data` in your backup to a different device.

### 5.3 Set a new password for a person

If the person can sign in, use Change password in Settings. If not:

1. Make a new user-defined script in Task Scheduler. Set the user to `root`.
2. Use this script, with the correct name and a new password:
   `/usr/local/bin/docker exec tally node src/reset-password.js "Name" "new password"`
3. Run the task one time.
4. Delete the task, because it contains the password.

## 6. Problems

| Problem | Solution |
|---|---|
| The site does not open. | Make sure that Tailscale is on. Make sure that the container operates. |
| `STOPPED: The download failed` | Make sure that the NAS has an internet connection. Run the task again. |
| `Is port 8381 in use?` | Change `PORT` at the top of the script. Run the task again. |
| There is no Tailscale address in `install.log`. | Set HTTPS Certificates to on in the Tailscale admin console. Run the task again. |
| Too many attempts at sign-in. | Wait one minute. |

## 7. Security

- Tally does not open a port to the internet. Do not make a port forward to it.
- Each person has the same permissions. Each person can see and change all data.
- The site stores the last figures on the phone. Sign out to erase them.
- The home network address does not use encryption. Use the Tailscale address.
