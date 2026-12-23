# Tally manual

Version 1.1.2, 23 December 2026. This manual uses Simplified Technical English (ASD-STE100).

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

## 4. Scan receipts

Tally Scan is an app for the Mac. It scans receipts, reads the text and sends the result to Tally. The text recognition operates on the Mac. No receipt goes to a different service.

### 4.1 Before you start

- Make sure that the Mac has macOS 14 or later.
- Make sure that Tally on the NAS has version 1.1.1 or later. The version is at the bottom of Settings.
- Make sure that the scanner operates in the Apple app Image Capture.

### 4.2 Install Tally Scan

1. Sign in to GitHub. Open `IanBauters/tally`, then Actions, then Build Tally Scan for Mac. Open the newest run with a green mark on `main`.
2. Below Artifacts, click `tally-scan`. Extract the file if the browser does not do this. Then open `Tally-Scan-1.0.1.pkg` in the folder `mac/out`. macOS shows a message and stops the installation, because the app is not notarised by Apple.
3. Open System Settings, then Privacy & Security.
4. Scroll down to Security, then click Open Anyway.
5. Type the name and the password of an administrator.
6. Do the steps of the installer. The app goes into the folder Applications.
7. Open Tally Scan.
8. Type the address of Tally. Use the Tailscale address if Tailscale is on the Mac.
9. If macOS asks for access to devices on the local network, click Allow.
10. Sign in with your name and password.

### 4.3 Scan

1. Put one or more receipts on the glass, with the text side down.
2. Put the receipts next to each other, not above each other. Keep a space of 1 cm or more between them.
3. Click Scan.
4. Wait until the page to check the receipt shows. The first receipt after you open the app can take one minute or more.

You can also use a picture or a PDF. Click Open Images, or drag the file to the window.

If a receipt is longer than the glass, make two scans and check them as two purchases.

If there is no connection to the NAS, the receipts wait on the Mac. The app sends them automatically.

### 4.4 Check a receipt

1. Compare the shop and the date with the scan.
2. Examine the lines with an orange mark. Tally is not sure about these lines.
3. If the amount of a product is empty, Tally could not read the price. Type the amount from the scan.
4. Select the correct category for each line.
5. Make sure that the sum is the same as the total on the receipt.
6. Click Save. If there are more receipts, the next receipt shows.

A discount has a negative amount. It gets the category of its product.

Tally remembers the category of each product. The next time, it selects this category for the same product.

If Tally did not read a receipt correctly, tap Recognised text at the bottom of the page. This shows the result of each way of reading.

You can also check a receipt on the phone. Open Purchases, then tap the receipt.

**CAUTION: DO NOT SCAN A RECEIPT THAT IS ALREADY PART OF THE MONTH TOTALS. TALLY WOULD COUNT IT TWO TIMES, AND IT CANNOT SEE THIS.**

## 5. Settings

- **Monthly budget:** a new budget applies from the current month. Earlier months keep their budget.
- **Include today:** when this is on, today is one of the remaining days.
- **Colour:** the colour puts a food category in the green, orange or red part of the balance.
- **Counts as a drink:** the category is part of the total for drinks, not of the total for food.
- **Monthly limit:** a maximum for one category. It does not change the total budget.
- **Carry what is left:** the remaining part of a limit goes to the next month. An amount above the limit does not.
- **Hide this category:** you cannot select the category for new purchases. Its old figures stay.

You can delete a category only if it has no purchases.

## 6. Maintenance

### 6.1 Install a new version

Watchtower downloads and installs new versions. To do this immediately, run the task `Tally install` again. The data stays in the folder `data`.

### 6.2 Restore a backup

Tally makes one backup each day and keeps the last 30.

1. Stop the container `tally` in Container Manager.
2. Open the folder `data`.
3. Move `tally.db`, `tally.db-wal` and `tally.db-shm` to a different folder. The last two files are not always there.
4. Copy the applicable file from `data/backups` to `data`.
5. Change the name of the copy to `tally.db`.
6. Run the task `Tally install` again. The task sets the correct file permissions and starts the container.

The daily backup does not include the scans. They are in the folder `data/receipts`.

The backups are on the same NAS as the data. Include the folder `docker/tally/data` in your backup to a different device.

### 6.3 Set a new password for a person

If the person can sign in, use Change password in Settings. If not:

1. Make a new user-defined script in Task Scheduler. Set the user to `root`.
2. Use this script, with the correct name and a new password:
   `/usr/local/bin/docker exec tally node src/reset-password.js "Name" "new password"`
3. Run the task one time.
4. Delete the task, because it contains the password.

## 7. Problems

| Problem | Solution |
|---|---|
| The site does not open. | Make sure that Tailscale is on. Make sure that the container operates. |
| `STOPPED: The download failed` | Make sure that the NAS has an internet connection. Run the task again. |
| `Is port 8381 in use?` | Change `PORT` at the top of the script. Run the task again. |
| There is no Tailscale address in `install.log`. | Set HTTPS Certificates to on in the Tailscale admin console. Run the task again. |
| Too many attempts at sign-in. | Wait one minute. |
| Tally Scan shows `No scanner connected`. | Connect the scanner to the Mac. Make sure that Image Capture shows the scanner. |
| The scanner does not answer. | Close Image Capture. Disconnect the scanner, connect it again, then click Scan. |
| Tally does not answer in Tally Scan. | Make sure that the address is correct. In System Settings, Privacy & Security, Local Network, make sure that Tally Scan is on. |

## 8. Security

- Tally does not open a port to the internet. Do not make a port forward to it.
- Each person has the same permissions. Each person can see and change all data.
- The site stores the last figures on the phone. Sign out to erase them.
- The home network address does not use encryption. Use the Tailscale address.
