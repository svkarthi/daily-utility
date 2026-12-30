"""Build captioned tutorial illustrations. Requires Pillow and ffmpeg on PATH.
Fonts are supplied by the project's Plus Jakarta Sans dependency.
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
import subprocess
import tempfile
import math

ROOT = Path(__file__).resolve().parents[1]
FONTS = ROOT / 'node_modules/@expo-google-fonts/plus-jakarta-sans'
OUT = ROOT / 'public/tutorials'
W, H = 1080, 1920

def font(size, bold=False):
    variant = '800ExtraBold' if bold else '500Medium'
    return ImageFont.truetype(str(FONTS / variant / f'PlusJakartaSans_{variant}.ttf'), size)

def wrap(draw, text, f, width):
    lines = []
    for word in text.split():
        if not lines or draw.textlength(lines[-1] + ' ' + word, font=f) > width:
            lines.append(word)
        else:
            lines[-1] += ' ' + word
    return lines

def render(name, steps, index, dest):
    title, detail, screen, rows = steps[index]
    accent = '#bba0ff'
    im = Image.new('RGB', (W,H))
    d = ImageDraw.Draw(im)
    for y in range(H):
        t = y/H
        d.line((0,y,W,y), fill=(int(49-31*t),int(19-9*t),int(105-60*t)))
    d.rounded_rectangle((72,75,148,151),radius=20,fill='#6d28d9')
    logo = Image.open(ROOT/'public/icon-192.png').convert('RGB').resize((76,76))
    im.paste(logo,(72,75))
    d.text((172,84),'Daily Utility',font=font(42,True),fill='white')
    d.text((72,205),name.upper(),font=font(27,True),fill=accent)
    y = 265
    for line in wrap(d,title,font(65,True),936):
        d.text((72,y),line,font=font(65,True),fill='white')
        y += 85
    d.rounded_rectangle((88,520,992,1320),radius=55,fill='#120e29',outline='#7252a5',width=3)
    d.rounded_rectangle((420,545,660,558),radius=8,fill='#514568')
    d.text((136,600),screen,font=font(39,True),fill='white')
    d.line((136,678,944,678),fill='#493663',width=3)
    for n,row in enumerate(rows):
        top=716+n*130
        d.rounded_rectangle((132,top,948,top+108),radius=22,fill='#34244f' if n==0 else '#211936',outline='#9c77f5' if n==0 else '#493663',width=3)
        d.text((160,top+26),row,font=font(34,n==0),fill='white' if n==0 else '#dbd1ee')
        if n==0:
            d.ellipse((896,top+70,920,top+94),fill='#bba0ff')
    y=1400
    for line in wrap(d,detail,font(39),920):
        d.text((80,y),line,font=font(39),fill='#e2d7fa')
        y+=54
    d.text((80,1730),f'{index+1} / {len(steps)}',font=font(27,True),fill=accent)
    for n in range(len(steps)):
        x=80+n*int(920/len(steps))
        d.rounded_rectangle((x,1790,x+int(920/len(steps))-12,1800),radius=5,fill=accent if n<=index else '#514568')
    im.save(dest)

SERIES = {
 'saved-places': ('Saved Places', [
  ('Save a place','Open Saved Places and start a new place.','Saved Places',['Add place','Saved locations']),
  ('Capture your location','Use your current GPS position. Adjust the pin on the map if needed.','Save Place',['Use current location','Map pin']),
  ('Add a landmark','Enter a name and note. Take or choose a photo, then save the place.','Save Place',['Name and notes','Choose Photo','Save Place']),
  ('Find it again','Open the saved place to navigate or share its location.','Place Details',['Navigate','WhatsApp','Share link'])]),
 'doc-scanner': ('Doc Scanner', [
  ('Start a scan','Open Doc Scanner and capture the document.','Doc Scanner',['Scan document','Choose from gallery']),
  ('Check the page','Review the detected edges. Crop, rotate or reorder pages as needed.','Scan Editor',['Crop and rotate','Add page','Enhancement']),
  ('Sign or redact','Add a signature or cover private details with a redaction before exporting.','Scan Editor',['E-Signature','Black-out redaction','Extract text']),
  ('Export your file','Choose PDF, JPG or PNG. For PDF, select a quality setting and share or save.','Export',['PDF','JPG / PNG','Quality and share'])]),
 'snap-vault': ('Snap Vault', [
  ('Save a screenshot','Open Snap Vault and choose a screenshot from your photos.','Snap Vault',['Add screenshot','Recent screenshots']),
  ('Organize it','Give it a title, choose a collection and add tags or a caption. Crop if needed.','Save Snap',['Title and collection','Tags and caption','Crop image']),
  ('Search the text','Extract text with OCR, then search for words in your saved screenshots.','Search Snaps',['Extract text','Search receipts']),
  ('Share the image','Open a snap and share it. On Android, both the image and notes are shared together in one tap.','Snap Details',['Share image','Caption and OCR text'])]),
 'pdf-reader': ('PDF Reader', [
  ('Open a PDF','Import a PDF from the library or open one from another app. Matching files are reused.','PDF Library',['Import PDF','Saved PDFs']),
  ('Resume reading','Reopen a file to return to your last page. Choose continuous scroll or single page.','PDF Viewer',['Resume last page','Reader settings','Continuous / Single']),
  ('Mark important pages','Search the document, save a bookmark or add a note to the current page.','PDF Viewer',['Find text','Save Bookmark','Notes & Highlights']),
  ('Combine or extract','Select PDFs in order to merge them, or use Extract / Split Page Range in the viewer.','PDF Tools',['Merge PDFs','Extract / Split Page Range'])]),
}

if __name__ == '__main__':
    OUT.mkdir(parents=True,exist_ok=True)
    for slug,(name,steps) in SERIES.items():
        with tempfile.TemporaryDirectory() as tmp:
            tmp=Path(tmp)
            for i in range(len(steps)):
                render(name,steps,i,tmp/f'{i}.png')
            # Each caption remains visible for ten seconds.
            manifest=tmp/'frames.txt'
            manifest.write_text(''.join(f"file '{tmp}/{i}.png'\nduration 10\n" for i in range(len(steps))) + f"file '{tmp}/{len(steps)-1}.png'\n")
            subprocess.run(['ffmpeg','-v','error','-y','-f','concat','-safe','0','-i',str(manifest),'-t',str(len(steps)*10),'-r','30','-c:v','libx264','-preset','fast','-crf','20','-pix_fmt','yuv420p','-movflags','+faststart',str(OUT/f'{slug}.mp4')],check=True)
            Image.open(tmp/'0.png').resize((270,480)).save(OUT/f'{slug}.jpg',quality=90)
