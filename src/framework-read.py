import sys
import zipfile
from pathlib import Path
from xml.etree import ElementTree

file = Path(sys.argv[1])
if file.suffix.lower() == ".docx":
    with zipfile.ZipFile(file) as doc:
        root = ElementTree.fromstring(doc.read("word/document.xml"))
    tag = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
    for para in root.iter(tag + "p"):
        print("".join(t.text or "" for t in para.iter(tag + "t")))
else:
    for wheel in (Path(__file__).parent / "vendor" / "pdf").glob("pypdf-*.whl"):
        sys.path.insert(0, str(wheel))
    from pypdf import PdfReader
    for page in PdfReader(file).pages:
        print(page.extract_text() or "")
