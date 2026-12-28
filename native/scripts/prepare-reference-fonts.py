"""Derive native font faces from the exact web reference font, locally in CI.
No external font download; preserve original glyphs and licence metadata.
"""
from pathlib import Path
import hashlib, json
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
root=Path(__file__).resolve().parents[2]
source=root/"frontend-clean/app/InterVariable.woff2"
raw=source.read_bytes()
blob=hashlib.sha1(("blob "+str(len(raw))+"\0").encode()+raw).hexdigest()
if blob!="5a8d3e72ad7ffb62af3b146e1b1f54ab5813a212": raise ValueError("Original Inter font source differs")
weights=[400,500,550,600,650,700,720,740,750,800,900]
output=root/"native/assets/reference-fonts"
output.mkdir(parents=True,exist_ok=True)
manifest={"sourceGitBlob":blob,"sourceSha256":hashlib.sha256(raw).hexdigest(),"faces":[]}
for weight in weights:
    with TTFont(source,recalcTimestamp=False) as original:
        if original.sfntVersion!="\x00\x01\x00\x00" or "fvar" not in original: raise ValueError("Expected original variable TrueType font")
        axes={a.axisTag:a.defaultValue for a in original["fvar"].axes}
        axis=next(a for a in original["fvar"].axes if a.axisTag=="wght")
        if not axis.minValue<=weight<=axis.maxValue: raise ValueError("Unsupported reference font weight")
        axes["wght"]=weight
        cmap=set(original.getBestCmap())
        licence=[(n.nameID,n.platformID,n.platEncID,n.langID,n.toUnicode()) for n in original["name"].names if n.nameID in (0,13,14)]
        face=instantiateVariableFont(original,axes,inplace=False,optimize=True,updateFontNames=False)
        face.flavor=None
        face["OS/2"].usWeightClass=weight
        # Each runtime alias has a unique native name; load the requested weight
        # as its own regular face so platforms do not synthesise another bold.
        face["OS/2"].fsSelection=(face["OS/2"].fsSelection&~(1|32))|64
        face["head"].macStyle &= ~3
        family="PKRReference"+str(weight)
        for name_id,value in [(1,family),(2,"Regular"),(3,family),(4,family),(6,family),(16,family),(17,"Regular")]:
            for platform,enc,language in [(3,1,1033),(1,0,0)]:
                face["name"].setName(value,name_id,platform,enc,language)
        target=output/(family+".ttf")
        face.save(target,reorderTables=True)
        face.close()
    with TTFont(target) as result:
        if "fvar" in result or result["OS/2"].usWeightClass!=weight or set(result.getBestCmap())!=cmap or not set(map(ord,"PKR0123456789$")).issubset(cmap):
            raise ValueError("Derived font lost original characters or weight")
        saved=[(n.nameID,n.platformID,n.platEncID,n.langID,n.toUnicode()) for n in result["name"].names if n.nameID in (0,13,14)]
        if saved!=licence: raise ValueError("Original licence metadata changed")
    manifest["faces"].append({"alias":family,"weight":weight,"bytes":target.stat().st_size,"sha256":hashlib.sha256(target.read_bytes()).hexdigest(),"glyphCoverage":len(cmap)})
(output/"manifest.json").write_text(json.dumps(manifest,indent=2)+"\n")
print("PASS exact web Inter source; "+str(len(weights))+" native static weights; complete glyph coverage and licence metadata preserved")
