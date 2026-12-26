# PDF Markup & Measure

This application opens PDF files and images. You can add markups, measure drawings and change pages. It operates without the internet.

Version: 1.5.0

## Functions

- **Markups:** text, callout, arrow, line, rectangle, ellipse, cloud, highlight, pen and image.
- **Measurements:** length, polylength, area, perimeter, count and angle. Set the scale from a known dimension or from a list.
- **Keep tool:** a tool stays selected after each markup. You can set this option to off.
- **Pages:** insert, delete, extract, merge, rotate and move.
- **Images:** open PNG, JPG, GIF, BMP and WebP files. Push Ctrl+V to paste a screenshot.
- **New documents:** make a blank PDF. You can select a grid, an engineering grid, a dot grid or lines as the background.
- **List of markups:** filter the list, read the totals and export the data to a CSV file.

The application saves markups as standard PDF annotations. Other PDF software can show them.

## Use the application

1. Download `dist/PDF-Markup-Measure.html`.
2. Double-click the file. It opens in Edge or Chrome.
3. Click **Open** and select a PDF or an image.
4. Push `?` to see the keyboard shortcuts.

Your files stay on your computer. The application does not upload them.

## Folders

| Folder | Contents |
|---|---|
| `src` | The application code and the page template |
| `libs` | The PDF libraries (pdf.js 3.11.174 and pdf-lib 1.17.1) |
| `dist` | The completed application in one HTML file |
| `desktop` | The Windows desktop application (Electron) |
| `qa` | The automatic tests |
| `third_party_licenses` | The licenses of the libraries |

## Build the HTML file

You must have Python 3.

1. Change the files in `src`. Do not change the file in `dist`.
2. Run this command:

   ```
   python3 build.py
   ```

The command writes `dist/PDF-Markup-Measure.html`. It also copies the file to `desktop/app`.

## Build the Windows application

You must have Node.js and an internet connection.

1. Run `python3 build.py`.
2. Run these commands:

   ```
   cd desktop
   npm ci
   npx electron-builder --win portable --x64
   ```

The `.exe` file goes into `desktop/out`. The file is larger than 100 MB. GitHub does not accept a file of this size in a repository. To share it, attach it to a GitHub Release.

## Run the tests

You must have Python 3, Node.js and qpdf.

```
cd qa
pip install -r requirements.txt
npm install
npx playwright install chromium
npm run fixtures
npm test
```

## Known limits

- The application can show an encrypted PDF, but it cannot save it.
- Bluebeam shows the measurements as usual markups. You cannot calculate them again in Bluebeam.
- The measurement points do not snap to the lines of the drawing.
- The Windows application has no digital signature. Windows can show a warning the first time.

Always do a check of important measurements against the dimensions on the drawing.

## Safety of your data

This repository is public. Do not upload project drawings, client files or passwords. The `.gitignore` file prevents the usual upload of PDF files.

## License

This application uses the PolyForm Strict License 1.0.0. The `LICENSE` file has the full terms.

- You can use the application for noncommercial purposes.
- You cannot use it for commercial purposes.
- You cannot distribute it.
- You cannot change it or make new works from it.

For other uses, ask the owner for permission.

This license does not apply to the libraries in `libs`. They have their own licenses. Refer to `THIRD_PARTY_NOTICES.md`.
