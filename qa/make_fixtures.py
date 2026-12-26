"""Make the test files in qa/fx. All content is synthetic."""
import os
from PIL import Image, ImageDraw
from pypdf import PdfReader, PdfWriter
from reportlab.lib.units import inch
from reportlab.pdfgen import canvas

os.chdir(os.path.dirname(os.path.abspath(__file__)))
os.makedirs('fx', exist_ok=True)

# three 36 x 24 in sheets; page 2 has /Rotate 90
c = canvas.Canvas('fx/plan_raw.pdf', pagesize=(36 * inch, 24 * inch))
for pg in range(3):
    c.setLineWidth(2); c.rect(inch, inch, 34 * inch, 22 * inch)
    c.setFont('Helvetica-Bold', 28); c.drawString(3 * inch, 21 * inch, f'SHEET S-20{pg + 1} PLAN')
    c.setLineWidth(1.5); c.line(4 * inch, 3 * inch, 10 * inch, 3 * inch); c.showPage()
c.save()
w = PdfWriter()
for i, p in enumerate(PdfReader('fx/plan_raw.pdf').pages):
    if i == 1:
        p.rotate(90)
    w.add_page(p)
w.write('fx/plan.pdf')

# 1200 x 800 "screenshot" with a blue header and a red square at a known position
im = Image.new('RGB', (1200, 800), 'white'); d = ImageDraw.Draw(im)
d.rectangle([0, 0, 1199, 80], fill=(31, 111, 235)); d.rectangle([100, 300, 299, 499], fill=(220, 0, 0))
d.text((120, 120), 'SCREENSHOT', fill='black'); im.save('fx/shot.png')
im = Image.new('RGBA', (400, 300), (0, 0, 0, 0)); ImageDraw.Draw(im).ellipse([20, 20, 380, 280], fill=(0, 160, 0, 200)); im.save('fx/alpha.png')
# JPEG with EXIF orientation 6: a 600 x 300 image that must show as 300 x 600
im = Image.new('RGB', (600, 300), (240, 200, 40)); ImageDraw.Draw(im).rectangle([0, 0, 99, 299], fill=(0, 0, 200))
ex = im.getexif(); ex[0x0112] = 6; im.save('fx/photo.jpg', exif=ex.tobytes(), quality=92)
Image.new('RGB', (200, 100), (10, 200, 200)).save('fx/small.gif')
Image.new('RGB', (320, 240), (90, 40, 160)).save('fx/pic.bmp')
Image.new('RGB', (320, 240), (250, 120, 0)).save('fx/pic.webp')
with open('fx/fake.png', 'wb') as f:
    f.write(b'not really a png')
print('Test files are in qa/fx')
