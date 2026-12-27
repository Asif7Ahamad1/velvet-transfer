"""Generate valid synthetic PNG, PDF, ZIP and CSV fixtures for local file-matrix tests.
Requires Pillow and ReportLab; no real/user files are read.
"""
import io, os, random, tempfile, zipfile
from pathlib import Path
from PIL import Image
from reportlab.pdfgen import canvas
from reportlab.lib.utils import ImageReader
p=Path(os.environ.get('VELVET_FIXTURE_DIR', str(Path(tempfile.gettempdir())/'velvet-qa')))
p.mkdir(parents=True,exist_ok=True)
rng=random.Random(20261227)
im=Image.frombytes('RGB',(1536,1536),rng.randbytes(1536*1536*3))
im.save(p/'image-test.png',compress_level=0)
im2=Image.frombytes('RGB',(1100,1100),rng.randbytes(1100*1100*3))
c=canvas.Canvas(str(p/'document-test.pdf'));c.drawImage(ImageReader(im2),20,60,width=540,height=540);c.drawString(40,625,'Velvet Transfer generated test document');c.save()
with zipfile.ZipFile(p/'archive-test.zip','w',compression=zipfile.ZIP_STORED) as z:z.writestr('synthetic-data.bin',rng.randbytes(8*1024**2-1024))
with zipfile.ZipFile(p/'large-archive.zip','w',compression=zipfile.ZIP_STORED) as z:
    with z.open('generated-content.bin','w',force_zip64=True) as f:
        for i in range(128):f.write(rng.randbytes(1024**2))
with open(p/'large-table.csv','wb') as f:
    row=b'example-id,synthetic-data,123456789,987654321,VelvetTransfer\n';block=row*(1024**2//len(row))
    for _ in range(256):f.write(block)
with open(p/'medium-table.csv','wb') as f:
    row=b'example-id,synthetic-data,123456789,987654321,VelvetTransfer\n';block=row*(1024**2//len(row))
    for _ in range(64):f.write(block)
for item in p.iterdir():
    if item.is_file():print(item.name,item.stat().st_size,round(item.stat().st_size/1024**2,3))
