import json, os, html
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
d = json.load(open(os.path.join(ROOT, 'tools/photos.json')))
rows = ''.join(f'<li><img src="img/{html.escape(v["f"])}" alt="" width="48" height="48"> <a href="{html.escape(v["page"])}">{html.escape(v["t"][5:])}</a> — {html.escape(v["by"] or "unknown")}, {html.escape(v["lic"] or "see page")}</li>' for k, v in sorted(d.items()))
open(os.path.join(ROOT, 'credits.html'), 'w').write(f'''<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Grab photo credits</title>
<style>body{{font:15px/1.4 system-ui,sans-serif;max-width:720px;margin:0 auto;padding:16px}}li{{display:flex;gap:8px;align-items:center;margin:6px 0}}img{{object-fit:cover;border-radius:6px;flex:none}}</style></head>
<body><p><a href="./">← Back to Grab</a></p><h1>Photo credits</h1><p>Stock photos come from Wikimedia Commons under their free licences, resized. Click a title for the original and its licence.</p><ul>{rows}</ul></body></html>''')
print(len(d), 'credits')
