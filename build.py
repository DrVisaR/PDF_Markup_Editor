"""Build the single-file application.

Puts the PDF libraries and src/app.js into src/template.html.
Writes dist/PDF-Markup-Measure.html and copies it into desktop/app for the Windows build.
"""
import pathlib
import shutil

root = pathlib.Path(__file__).resolve().parent
PARTS = [
    ('__PDFJS_WORKER__', 'libs/pdf.worker.min.js'),
    ('__PDFJS__', 'libs/pdf.min.js'),
    ('__PDFLIB__', 'libs/pdf-lib.min.js'),
    ('__APP__', 'src/app.js'),
]


def read(name):
    return (root / name).read_text(encoding='utf-8')


page = read('src/template.html')
for marker, name in PARTS:
    assert page.count(marker) == 1, marker
    page = page.replace(marker, read(name).replace('</script', '<\\/script'))

out = root / 'dist' / 'PDF-Markup-Measure.html'
out.parent.mkdir(exist_ok=True)
out.write_bytes(page.encode('utf-8'))
shutil.copyfile(out, root / 'desktop' / 'app' / out.name)
print(out, out.stat().st_size, 'bytes')
