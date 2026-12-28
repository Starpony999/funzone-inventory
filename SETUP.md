# Connect the inventory app to Google Sheets

The website is public, so it cannot hold a password. Instead, a small Google script runs as you and edits the spreadsheets. The store phones only need the link to that script and a PIN you choose. Staff do not sign in with Google.

You only do this once. After that, each phone gets the link and the PIN from the menu.

## What you need

- The Google account that can edit **FunZone Inventory 2026** and **FunZone Barcodes**.
- About 15 minutes at a computer.
- The file `apps-script/Code.gs` from this project. On GitHub, open that file and use the Raw button so you can copy the whole script.

## 1. Open the script editor

1. Open the spreadsheet **FunZone Inventory 2026**.
2. In the menu bar, click **Extensions**.
3. Click **Apps Script**.
4. A new tab opens. At the top left, click the project name (it usually says "Untitled project") and rename it to **Fun Zone Inventory**.
5. If you see a file called `Code.gs` with a few lines of sample code, click into it and select all (`Ctrl+A` or `Cmd+A`), then delete it.
6. Paste the entire contents of `apps-script/Code.gs`.
7. Click the save icon (or `Ctrl+S` / `Cmd+S`).

## Let the script open both spreadsheets

The script edits **FunZone Inventory 2026** and **FunZone Barcodes**. Those are two different files. If the Apps Script project is limited to the one spreadsheet you opened, saving a count fails with:

`Specified permissions are not sufficient to call SpreadsheetApp.openById`

That limit shows up when the project has `@OnlyCurrentDoc`, or when `appsscript.json` does not list the spreadsheet scope. Do not add `@OnlyCurrentDoc` to `Code.gs`.

1. In the Apps Script left sidebar, click the gear icon (**Project Settings**).
2. Turn on **Show "appsscript.json" manifest file in editor**.
3. Go back to the editor and open `appsscript.json`.
4. Add an `oauthScopes` list. Keep the lines Google already put in the file (`timeZone`, `exceptionLogging`, `runtimeVersion`). If `oauthScopes` is already there, replace that list with this one.

```json
"oauthScopes": [
  "https://www.googleapis.com/auth/spreadsheets",
  "https://www.googleapis.com/auth/script.external_request",
  "https://www.googleapis.com/auth/drive"
]
```

The first scope is the one that fixes the `openById` error. The second is the external-request scope the web app needs. The third lets the script find the yearly inventory file in the Fun Zone Information folder and, when a new year starts, create `FunZone Inventory <year>` in that folder. `drive.readonly` is not enough to create or move that file. Once this list is set, Apps Script will not add scopes on its own, so leave all three in place.

5. Save `appsscript.json`.

A full file, if yours is almost empty, looks like this:

```json
{
  "timeZone": "America/Chicago",
  "exceptionLogging": "STACKDRIVER",
  "runtimeVersion": "V8",
  "oauthScopes": [
    "https://www.googleapis.com/auth/spreadsheets",
    "https://www.googleapis.com/auth/script.external_request",
    "https://www.googleapis.com/auth/drive"
  ]
}
```

## 2. Choose a PIN

1. In the Apps Script left sidebar, click the gear icon (**Project Settings**).
2. Scroll to **Script properties**.
3. Click **Add script property**.
4. Property: `FUNZONE_PIN`
5. Value: a PIN you will tell the staff. Use at least 8 characters. It can be a word. Example shape: `funzone-park-42`. Do not use `1234`.
6. Click **Save script properties**.

The PIN is not stored in the website. Do not put it in GitHub, in a text message thread that lots of people can scroll back through, or in `js/config.js`.

## 3. Deploy it

1. Click the blue **Deploy** button at the top right.
2. Click **New deployment**.
3. Next to "Select type", click the gear icon.
4. Choose **Web app**.
5. Description: `Fun Zone inventory`
6. Execute as: **Me** (your Google account).
7. Who has access: **Anyone**.
   This does not make the spreadsheet public. It lets the store phones call the script without a Google sign-in. The PIN is what stops other people.
8. Click **Deploy**.
9. Google will ask you to authorize the script. Click **Authorize access**, pick your Google account, and continue.
10. If you see "Google hasn't verified this app", that is expected. It is your own script.
    - Click **Advanced**.
    - Click **Go to Fun Zone Inventory (unsafe)**.
    - Click **Allow**.
11. Copy the **Web app URL**. It ends in `/exec`. Keep this somewhere private, the same way you keep the PIN.

Leave the deployment as **Anyone**. "Anyone with a Google account" will pop a sign-in on the store phones and the app will not be able to connect.

## 4. Put the link on a phone

1. On the phone, open https://starpony999.github.io/funzone-inventory/
2. Tap the **☰** menu.
3. Tap **Sheet connection**.
4. Paste the web app URL.
5. Type the PIN.
6. Tap **Save on this phone**.
7. Tap **Test connection**. It should say it is connected.

Testing the connection does not change the spreadsheet. The first time someone picks Wentzville or Cottleville, the script looks for this month's tab (right now that is `WPR - Oct 2026` or `CPR - Oct 2026`). If that tab is missing, it copies the latest older tab for that store and renames the copy. On the copy only, it clears pounds (F), ounces (G), Front (J), Back (K), Break Room (L), and bins (U), from row 2 down through the last row. That includes plain numbers and hand math such as `=72*2-12`. It does not change September. It leaves a formula that names another cell or uses a function, such as `=J2` or `=SUM(J2:L2)`. Names, ticket values, pieces per ounce, position codes, full-bin counts, and the other columns stay as they were.

Do this on each store phone. The link and PIN are saved on that phone only.

You can instead paste the web app URL into `js/config.js` and publish the site again. Do not do that unless you mean to: the site is public, so the URL would be public, and the PIN would be the only lock. Leave `js/config.js` blank and use the phone screen.

## 5. Try Testing mode before a real count

1. Open the **☰** menu.
2. Turn on **Testing mode**.
3. A **Testing** badge appears at the top. Leave it on while you practice.
4. Count something, match a barcode, or add a new product. It shows on the phone and is not written to the sheet.
5. Turn **Testing mode** off when you want real counts to save.

## Update the script so a new month starts blank

Copying September into October was keeping September's counts. On Cottleville, Back still had hand math such as `=72*2-12`, `=6*12-1`, and `=100+1200`. Those are formulas, so the first clear left them. The script now clears that hand math on the new tab, and a new count can replace the same kind of cell on the current tab. A formula that names another cell, such as `=J2` or `=SUM(J2:L2)`, is still left alone. The script on Google is a separate paste. Paste this version even if you already pasted an earlier one.

1. Open **FunZone Inventory 2026**.
2. Click **Extensions**, then **Apps Script**.
3. Click into `Code.gs`, select all, and delete it.
4. On GitHub, open `apps-script/Code.gs` on `main`, click **Raw**, and copy the whole file.
5. Paste it into the script editor and click the save icon.
6. Open `appsscript.json` and confirm the `oauthScopes` list from **Let the script open both spreadsheets** is still there. Add it if it is missing. Save.
7. Click **Deploy**, then **Manage deployments**.
8. Click the pencil on the web app.
9. Set Version to **New version**.
10. Click **Deploy**.
11. If Google asks you to authorize again, allow it.

The web app link and the PIN stay the same. Phones do not need a new link.

Version 8 of the script also ignores a leftover count from an earlier month when the phone would otherwise subtract it from this month, and it ignores a repeated save of the same count. Paste and deploy a **New version** the same way as above. Until that version is live, the phone still keeps leftover earlier-month lines from changing this month.

This does not edit a tab that is already there, and it does not edit September. `CPR - Oct 2026` was already created with September's counts still in it. Wentzville's October tab needs the same check if it was created the same way.

If that October tab does not have real October counts yet:

1. Open **FunZone Inventory 2026**.
2. Right-click the October tab (`CPR - Oct 2026` or `WPR - Oct 2026`) and click **Delete**. Do not delete September.
3. On a phone, open the app and pick that store. The script copies September again and leaves F, G, J, K, L, and U blank.

Do that only after this new script is deployed. If you delete the tab first, the old script copies the hand math again.

If staff have already entered real October counts on that tab, do not delete it. Clear the leftover September numbers yourself in columns F, G, J, K, L, and U, including cells that show a formula made only of numbers and + − × ÷. Leave a formula that mentions another cell, and leave every other column alone.

## Bin items

The barcodes spreadsheet has a tab named **Bin Items**. Column A is a short name, B is the Wentzville item name, C is the Cottleville item name, D is whether Cottleville has a second bin (a checkbox, or Yes), and E is notes. The names in B and C have to match column A on that store's month tab. Only those items, and only in Front, are counted as a bin. If the tab is missing, the app does not offer bins.

Paste `apps-script/Code.gs` and deploy a **New version** before staff use this. The phone cannot read the Bin Items tab until that version is published. The link and PIN stay the same.

An item can have pieces in an inner, pieces in a case, both with different numbers, or neither. On the count screen, tap **Inners or cases?** Leave a size blank if that item does not use it. Inners multiply by the inner size, cases multiply by the case size, and the phone shows the total pieces. A product name that already says a size, such as `(36/box)` or `(12/bag)`, still counts that way: bag means inner, and box means case. So does an older **Pack Sizes** row that only has one size.

Those sizes are saved on the **Barcodes** tab of the barcodes spreadsheet, in **Pieces per inner** and **Pieces per case**. The script finds those headers or adds them after the existing columns. Inner and case are the same at Wentzville and Cottleville, including when the two stores spell the item a little differently. If an item has more than one barcode row, those rows stay in sync. An item that is not on the Barcodes tab yet still uses the older **Pack Sizes** tab, matching the name at either store. Older Pack Sizes headers Pieces per bag and Pieces per box are read the same way. The product name on the month tab is not changed. **Testing mode** keeps the choice on the phone and does not write the sheet. Paste `Code.gs` and deploy a **New version** before the sheet stores inner and case on Barcodes. Until then, the phone still remembers the sizes.

Version 9 of the script is the one that writes inner and case on the Barcodes tab. Paste and deploy a **New version** the same way as above. The first catalog load adds the two columns if they are missing, and copies a known Pack Sizes value onto a barcode row that does not have those sizes yet.

Version 10 of the script creates next year's inventory spreadsheet and January tabs. Paste and deploy a **New version** the same way as above, and confirm `appsscript.json` uses the Drive scope in **Let the script open both spreadsheets**.

## Update the script before staff weigh a new item

The app asks how many pieces are in a weighed amount, with ounces (starting at 10) and a piece count, then writes pieces divided by ounces into column D. The script on Google has to be the new one or column D stays blank.

1. Open **FunZone Inventory 2026**.
2. Click **Extensions**, then **Apps Script**.
3. Click into `Code.gs`, select all, and delete it.
4. On GitHub, open `apps-script/Code.gs`, click **Raw**, and copy the whole file.
5. Paste it into the script editor and click the save icon.
6. Click **Deploy**, then **Manage deployments**.
7. Click the pencil on the web app.
8. Set Version to **New version**.
9. Click **Deploy**.

The web app link and the PIN stay the same. Phones do not need a new link. Do this before anyone weighs an item that is missing pieces per ounce. Until you do, the phone can still count, but column D will not update.

## Containers, back-room containers, and barcode undo

Paste `apps-script/Code.gs` and deploy a **New version** before staff use these. The web app link and the PIN stay the same.

**Containers.** The barcodes spreadsheet gets a tab named **Containers**, with columns Container, Empty weight lb, Empty weight oz, and Notes. The script creates that tab the first time someone saves a new container, if it is not there yet. After a weight, the phone asks which container it was in, including No container and + New container. The empty weight is subtracted before columns F and G are written. The phone remembers the last container for that item at that store, and still shows the choice. If the container is heavier than the scale, the count is not saved.

**Back Containers.** Add a tab named **Back Containers** on the same spreadsheet, with columns Item, WPR item name, CPR item name, Container, Full count (pieces), and Notes. The script also creates this tab if it is missing, the first time a full count is saved. Only items listed there, and only in Back, get a Container count (quarter, half, three quarters, or full, and more than one container). Pieces are the full count times the quarters, added into column K. If the full count cell is empty, the phone asks and writes that cell.

**Barcode undo.** After a barcode is linked, the phone shows Undo for about 10 seconds. The menu also has Recent barcode links. Undo removes the link on the phone. On the sheet it only changes the cell this phone wrote: a brand-new row is removed, and a name that replaced an older name is put back. If someone has edited that cell since, the script leaves it alone.

**Pieces by weight.** The old “how many pieces equal 10 oz?” question is now two boxes: ounces (starts at 10, and can be a decimal) and number of pieces. Column D is still pieces divided by ounces.

**Front counts.** Front is loose pieces only. Bins stay as they are, with Count instead. Back and Break Room still have inners and cases.

**New month tabs.** A new month tab is inserted at the front of the workbook. The same columns are cleared as before: F, G, J, K, L, and U. Columns I and T, and every other column, stay.

## Quick count groups

Paste `apps-script/Code.gs` and deploy a **New version** so the phone can read this tab. The link and PIN stay the same.

On the barcodes spreadsheet, the tab **Quick Count Groups** lists the buttons under search: Legos, Monopoly, Squishmallows, Melissa & Doug Animals, and Plush. To add another button, type a new row.

- **Group** is the button name.
- **Style** is `Circles` (0, 1, 2, 3+) or `Counter` (minus, the number, plus).
- **Match words** are pieces of the product name, separated by commas. `lego` matches every Lego.
- **Exclude words** leave a product out when its name contains one of those words.
- **Store** is `WPR`, `CPR`, or `Both`.
- **Also include** is extra product names, separated by semicolons, when the name does not contain the match words.

Squishmallows and Plush use Counter. The others use Circles. Plush leaves out Squishmallows and Melissa & Doug so a product is only on one list.

## Session cards and the sheet totals

Paste `apps-script/Code.gs` and deploy a **New version** so the session cards can read Front, Back, Break Room, and the item Total from the month tab. Until that version is published, the cards still add up only the counts saved on that phone. The link and PIN stay the same.

## When you change the script later

1. Apps Script → **Deploy** → **Manage deployments**.
2. Click the pencil on the web app.
3. Version: **New version**.
4. Click **Deploy**.

The web app URL stays the same. Phones do not need a new link.

## A new year

You do not make next year's spreadsheet by hand. The first time a phone opens Wentzville or Cottleville in January, the script looks in the shared Drive folder **Fun Zone Information** for `FunZone Inventory 2027` (or whatever the year is). If that file is not there, it creates it in that same folder.

The new file starts with a blank `Sheet1`. The script copies that store's latest tab from the previous year's file (`WPR - Dec 2026` or `CPR - Dec 2026`), names the copy `WPR - Jan 2027` or `CPR - Jan 2027`, and clears the same count columns as any other new month: F, G, J, K, L, and U. Names, ticket values, pieces per ounce, formulas, and headers stay. After the first real tab is in the file, the blank `Sheet1` is removed.

If Wentzville is opened on January 1 and Cottleville is opened later, Cottleville still copies from `CPR - Dec 2026`. Two phones opening at the same time do not create two yearly files or two copies of the same January tab.

Paste `apps-script/Code.gs` and deploy a **New version** before January. Version 10 is the one that creates the yearly file. The `oauthScopes` list must include `https://www.googleapis.com/auth/drive` (not `drive.readonly`) so the script can put the new file in the Fun Zone Information folder. If Google asks you to authorize again after that scope change, allow it. The web app link and the PIN stay the same.

## How a count lands on the sheet

This is the behavior to confirm. The app does not type over a formula that names another cell or uses a function (the gray cells that calculate totals). Hand math in a count cell, such as `=72*2-12`, is treated as the count that is already there.

- **Pieces** are added to the section column. Front is column J, Back is column K, Break Room is column L. A second count of the same item adds to the number already there. Column I ("How many in front") is not used. On the 2026 sheets, front counts are already in J, and the total formula still includes whatever is in I.
- **Weight** always goes in columns F and G (pounds and ounces), even if you weighed some in Front and some in Back. The sheet only has one weight pair per product. The app adds the ounces together, then splits them back into pounds and ounces. It does not also put those pieces in J, K, or L, because column H already turns the weight into pieces and that would count them twice.
- **Pieces per ounce** (column D): if it is blank, the phone asks how many pieces equal 10 ounces, divides by 10, and uses that for the count. On the sheet, if at least half of the filled D cells on that tab are formulas, it writes `=that number/10`. If most of them are plain numbers, it writes the result of the division. It does not replace a D cell that already has a formula. With **Testing mode** turned on, the phone still uses the number for this count and does not write column D.
- **Bins** go in column U as quarters. Quarter is 1, Half is 2, 3-Quarters is 3, Full is 4. At Cottleville the second bin is added on, which matches the sheet: two full bins is 8, and a full bin plus a 3-quarter bin is 7. Column M recalculates the piece estimate. Wentzville only asks about one bin.
- **Yes, add it** adds that count on the sheet. **Replace the earlier one** only fixes counts from this same session on this phone: the sheet changes by the difference. Counts from an earlier day, or from another phone, stay on the sheet.
- **Undo** takes back the amount this phone just sent for that line, unless Testing mode is blocking count saves.
- **Start a new session** only clears the list on the phone. It does not remove anything from the sheet.
- **New products** get a new row: column A is the name, column B is the ticket value, and the total formulas are copied so the row still adds up. Pieces per ounce (column D) and the full-bin count (column T) are left blank, because the app does not know them yet. Fill those in on the sheet when you know them.
- **A new month tab** keeps names, ticket values, pieces per ounce, position codes, full-bin counts, total formulas, and every column except the count inputs. On the new tab only, F, G, J, K, L, and U are cleared from row 2 through the last row. Plain numbers are cleared. So is hand math whose formula, after the `=`, is only digits, spaces, decimal points, and `+ - * / ( )`, such as `=72*2-12` or `=(7*4+7+36)*12`. A formula that contains a letter, because it names a cell or a function, is left as it is. Column I, the checkbox, and "Count is off by" are not cleared. The previous month's tab is not changed. A tab that already exists (including an October tab created before this fix) is not cleared again.
- **Column D** is used the same way the sheet's own weight formula uses it: pieces per ounce. The column header says it can also mean per box. Weight counts follow the formula.
- **Barcodes** stay as text so a leading zero is not dropped. Teaching the app a barcode fills in that store's name on the existing row, or adds a row if the barcode is new. The other store's name is left as it is.
- Counts made while **Testing mode** is on are not sent later, even if you turn the switch off. They stay in the on-screen list only. Editing that line after the switch is off will send the edited amount.

If a count cell's formula names another cell or uses a function, the app leaves it alone and says so on the phone. Hand math in that cell is replaced by the new count.
