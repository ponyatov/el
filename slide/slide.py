#!/usr/bin/env python3
# Генератор видеослайдов из Markdown (см. slide/README.md).
#
# Конвейер:
#   1. Markdown -> блоки (заголовки/пункты/абзацы/картинки)
#   2. каждый блок -> речевой фрагмент через TTS (piper или espeak-ng)
#   3. из длительностей фрагментов -> субтитры SRT
#   4. слайд рендерится в PNG на каждый фрагмент, активный блок подсвечен
#   5. PNG+аудио склеиваются через ffmpeg в горизонтальное видео 1920x1080
#
# Требуется:
#   - python3
#   - ffmpeg + ffprobe
#   - TTS: piper (модель в $PIPER_RU_MODEL / $PIPER_EN_MODEL) или espeak-ng
#   - рендер HTML->PNG: chromium | chromium-browser | google-chrome | wkhtmltoimage
#
# Примеры:
#   slide/slide.py slide/0_Введение/1_Темы/1_Схемотехника.md -o /tmp/1.mp4
#   slide/slide.py slide.md --lang en --keep --workdir /tmp/work
#   PIPER_RU_MODEL=/opt/piper/ru_RU-irina-medium.onnx slide/slide.py slide.md

import argparse
import html
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from xml.sax.saxutils import escape as xml_escape

# --- вёрстка (см. slide/README.md) ----------------------------------------- #
WIDTH, HEIGHT = 1920, 1080          # пиксели, горизонтальная ориентация
MM_W, MM_H = 114, 64                 # физический размер экрана, мм (Honor STF-L09)
BG = "#222222"                       # тёмный фон
MIN_FONT_PX = 34                     # >= 2 мм при 1080 px / 64 мм
MM_PX = HEIGHT / MM_H                # px на 1 мм по вертикали (~16.9)
PAD_PX = round(2 * MM_PX)            # поля 2 мм по краям слайда

# --- параметры выходного видео (требования RuTube) ------------------------- #
# контейнер MP4, H.264 High@4.1, yuv420p, 25 fps, AAC 48 кГц stereo,
# moov-атом в начале файла (+faststart) — для стриминга/загрузки на RuTube
RUTUBE_VCODEC = ["-c:v", "libx264", "-profile:v", "high", "-level", "4.1",
                 "-pix_fmt", "yuv420p", "-crf", "20", "-preset", "medium",
                 "-r", "25", "-g", "50", "-tune", "stillimage"]
RUTUBE_ACODEC = ["-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2"]
RUTUBE_MUX = ["-movflags", "+faststart"]

TEMPLATE = """<!doctype html>
<html lang="__LANG__">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=__W__, initial-scale=1">
<style>
  /* экран телефона Honor STF-L09: __W__×__H__ px = __MW__×__MH__ мм (горизонт.) */
  @page { size: __MW__mm __MH__mm; margin: 0; }
  html, body { margin:0; padding:0; background:__BG__; overflow:hidden; }
  /* слайд фиксирован __W__×__H__ px и масштабируется под экран скриптом */
  #stage {
    position:absolute; top:0; left:0; transform-origin:top left;
    width:__W__px; height:__H__px;
  }
  .slide {
    width:__W__px; height:__H__px; box-sizing:border-box;
    padding:__PAD__px; display:flex; flex-direction:column;
    justify-content:center;
    background:__BG__; color:#e8e8e8;
    font-family:'DejaVu Sans','Liberation Sans',sans-serif;
  }
  /* содержимое авто-масштабируется скриптом, чтобы весь слайд уместился в кадр */
  .content { display:flex; flex-direction:column; gap:32px; }
  .blk { opacity:.30; }
  .blk.static { opacity:1; }
  .blk.active { opacity:1; }
  .blk.active * { color:#ffcc66; }
  a { color:#7fd4ff; text-decoration:none; }
  a:hover { text-decoration:underline; }
  h1 { font-size:104px; line-height:1.1; margin:0; }
  h2 { font-size:76px;  line-height:1.15; margin:0; }
  h3 { font-size:60px;  line-height:1.2;  margin:0; }
  h4, h5, h6 { font-size:__MIN__px; margin:0; }
  p  { font-size:56px; line-height:1.3; margin:0; }
  .li { font-size:56px; line-height:1.3; }
  .li::before { content:'\\2022 '; color:#888; }
  img { max-width:100%; max-height:520px; align-self:center; }
</style>
</head>
<body>
<div id="stage">
<div class="slide" id="slide">
<div class="content" id="content">
__BODY__
</div>
</div>
</div>
<script>
  (function () {
    var W = __W__, H = __H__;
    var stage = document.getElementById('stage');
    var slide = document.getElementById('slide');
    var content = document.getElementById('content');

    /* масштаб слайда под окно браузера (превью в реальном браузере) */
    function fitWindow() {
      var s = Math.min(window.innerWidth / W, window.innerHeight / H);
      stage.style.transform = 'scale(' + s + ')';
      stage.style.left = Math.max(0, (window.innerWidth - W * s) / 2) + 'px';
      stage.style.top = Math.max(0, (window.innerHeight - H * s) / 2) + 'px';
    }

    /* авто-подгонка содержимого: ужать, чтобы весь слайд уместился в кадр */
    function fitContent() {
      var cs = window.getComputedStyle(slide);
      var avail = slide.clientHeight
        - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      var innerW = slide.clientWidth
        - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      var z = 1, hn = 0;
      for (var i = 0; i < 6; i++) {
        content.style.zoom = 1;
        content.style.width = (innerW / z) + 'px';
        hn = content.scrollHeight;
        if (z * hn <= avail) break;
        z = Math.max(0.1, avail / hn);
      }
      content.style.zoom = z;
      content.style.width = (innerW / z) + 'px';
    }

    function fit() { fitContent(); fitWindow(); }
    window.addEventListener('resize', fit);
    window.addEventListener('load', fit);
    fit();
  })();
</script>
</body>
</html>
"""


class Block:
    """Один логический блок слайда: вёрстка + текст для озвучки."""

    __slots__ = ("kind", "text", "src", "raw", "level")

    def __init__(self, kind, text, src=None, raw=None, level=0):
        self.kind = kind            # h1..h6 | li | p | img
        self.text = text            # очищенный текст (для TTS и субтитров)
        self.src = src              # путь картинки для kind == "img"
        self.raw = text if raw is None else raw  # исходный inline-markdown
        self.level = level          # уровень вложенности списка (0 — верхний)


# --- разбор Markdown ------------------------------------------------------- #

def clean(text):
    """Убирает Markdown-разметку и Obsidian wiki-ссылки, оставляя текст."""
    text = re.sub(r"!\[([^\]]*)\]\([^)]*\)", r"\1", text)      # ![alt](url) -> alt
    text = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", text)       # [label](url) -> label
    text = re.sub(r"\[\[([^\]|]+)\|([^\]]+)\]\]", r"\2", text)  # [[t|label]] -> label
    text = re.sub(r"\[\[([^\]]+)\]\]", r"\1", text)            # [[target]] -> target
    text = re.sub(r"\*\*([^*]+)\*\*", r"\1", text)             # **bold**
    text = re.sub(r"\*([^*]+)\*", r"\1", text)                 # *italic*
    text = re.sub(r"__([^_]+)__", r"\1", text)
    text = re.sub(r"_([^_]+)_", r"\1", text)
    text = re.sub(r"`([^`]+)`", r"\1", text)                   # `code`
    text = re.sub(r"</?(?:a|b|i|u|em|strong|br|p|div|span|code|pre"
                  r"|sub|sup|img|h[1-6])\b[^>]*>", "", text)   # html-теги
    return text.strip()


def parse_md(text):
    """Markdown -> список Block (заголовки, пункты, абзацы, картинки).

    Отступ пункта списка задаёт уровень вложенности: `    - child` внутри
    `- parent` рендерится вложенным пунктом (см. `Block.level`).
    """
    blocks = []
    para = []
    indents = []                    # стек ширин отступов открытых уровней

    def flush():
        if para:
            joined = " ".join(para).strip()
            if joined:
                blocks.append(Block("p", clean(joined), raw=joined))
            para.clear()

    for raw in text.splitlines():
        line = raw.rstrip()
        stripped = line.strip()
        if not stripped or stripped.startswith("<!--"):
            flush()
            indents.clear()         # пустая строка закрывает список
            continue

        m = re.match(r"^(#{1,6})\s+(.*)$", stripped)
        if m:
            flush()
            indents.clear()
            blocks.append(Block(f"h{len(m.group(1))}", clean(m.group(2)),
                                raw=m.group(2)))
            continue

        m = re.match(r"^!\[([^\]]*)\]\(([^)]+)\)$", stripped)
        if m:
            flush()
            indents.clear()
            blocks.append(Block("img", clean(m.group(1)), src=m.group(2),
                                raw=m.group(1)))
            continue

        m = re.match(r"^(?:[-*+]|\d+[.)])\s+(.*)$", stripped)
        if m:
            flush()
            indent = len(line) - len(line.lstrip())
            while indents and indent < indents[-1]:   # закрываем уровни
                indents.pop()
            if not indents or indent > indents[-1]:   # открываем новый
                indents.append(indent)
            blocks.append(Block("li", clean(m.group(1)), raw=m.group(1),
                                level=len(indents) - 1))
            continue

        indents.clear()             # обычный абзац прерывает список
        para.append(stripped)

    flush()
    return blocks


# --- вёрстка HTML и рендер PNG -------------------------------------------- #

def resolve_src(src, md):
    """Относительный путь картинки -> абсолютный file:// URI."""
    path = Path(os.path.expanduser(src))
    if not path.is_absolute():
        path = (md.parent / src).resolve()
    return path.as_uri()


def inline_html(s):
    """Inline-markdown -> HTML; URL, e-mail и ссылки становятся кликабельными."""
    pattern = re.compile(
        r"\[([^\]]*)\]\(([^)]+)\)"          # 1 метка, 2 адрес
        r"|\[\[([^\]|]+)\|([^\]]+)\]\]"     # 3 цель, 4 метка
        r"|\[\[([^\]]+)\]\]"                # 5 цель
        r"|(https?://[^\s<>()\[\]]+)"       # 6 url
        r"|([\w.+-]+@[\w-]+\.[\w.-]+)")     # 7 e-mail
    out, pos = [], 0
    for m in pattern.finditer(s):
        out.append(html.escape(s[pos:m.start()]))
        if m.group(1) is not None:
            out.append(f'<a href="{html.escape(m.group(2), quote=True)}">'
                       f'{html.escape(m.group(1))}</a>')
        elif m.group(4) is not None:
            out.append(html.escape(m.group(4)))          # [[цель|метка]]
        elif m.group(5) is not None:
            out.append(html.escape(m.group(5)))          # [[цель]]
        elif m.group(6) is not None:
            u = m.group(6)
            out.append(f'<a href="{html.escape(u, quote=True)}">'
                       f'{html.escape(u)}</a>')
        else:
            e = m.group(7)
            out.append(f'<a href="mailto:{html.escape(e, quote=True)}">'
                       f'{html.escape(e)}</a>')
        pos = m.end()
    out.append(html.escape(s[pos:]))
    return "".join(out)


def build_html(blocks, active, md, lang):
    """Собирает HTML слайда; блок `active` подсвечен, остальные приглушены."""
    items = []
    for i, b in enumerate(blocks):
        cls = "blk"
        if active is None or not b.text:
            cls += " static"                 # превью / без озвучки — всегда виден
        elif i == active:
            cls += " active"
        if b.kind == "img":
            inner = (f'<img src="{resolve_src(b.src, md)}" '
                     f'alt="{html.escape(b.text)}">')
        elif b.kind == "li":
            lvl = getattr(b, "level", 0)
            style = f' style="margin-left:{lvl * 64}px"' if lvl else ""
            inner = f'<p class="li"{style}>{inline_html(b.raw)}</p>'
        else:
            tag = b.kind if re.fullmatch(r"h[1-6]", b.kind) else "p"
            inner = f"<{tag}>{inline_html(b.raw)}</{tag}>"
        items.append(f'<div class="{cls}">{inner}</div>')

    return (TEMPLATE
            .replace("__LANG__", lang)
            .replace("__BG__", BG)
            .replace("__W__", str(WIDTH))
            .replace("__H__", str(HEIGHT))
            .replace("__MW__", str(MM_W))
            .replace("__MH__", str(MM_H))
            .replace("__MIN__", str(MIN_FONT_PX))
            .replace("__PAD__", str(PAD_PX))
            .replace("__BODY__", "\n".join(items)))


def render_png(html_file, out_png):
    """HTML -> PNG (chromium headless или wkhtmltoimage)."""
    html_file = Path(html_file).resolve()
    out_png = Path(out_png).resolve()
    out_png.parent.mkdir(parents=True, exist_ok=True)
    for name in ("chromium", "chromium-browser", "google-chrome"):
        exe = shutil.which(name)
        if exe:
            run([exe, "--headless=new", "--no-sandbox", "--disable-gpu",
                 "--hide-scrollbars", f"--window-size={WIDTH},{HEIGHT}",
                 f"--screenshot={out_png}", html_file.as_uri()])
            return
    if shutil.which("wkhtmltoimage"):
        run(["wkhtmltoimage", "--enable-local-file-access",
             "--width", str(WIDTH), "--height", str(HEIGHT),
             str(html_file), str(out_png)])
        return
    sys.exit("нет рендера HTML->PNG: установите chromium или wkhtmltopdf")


# --- TTS ------------------------------------------------------------------- #

def synth_piper(text, out_wav, model):
    run([shutil.which("piper"), "--model", model, "--output_file", str(out_wav)],
        input=text.encode("utf-8"))


def synth_espeak(text, out_wav, lang):
    voice = {"ru": "ru", "en": "en"}.get(lang, lang)
    run(["espeak-ng", "-v", voice, "-s", "150", "-w", str(out_wav), text])


def find_piper_model(lang):
    """Ищет .onnx-модель piper: env-переменная или стандартные каталоги."""
    for var in (f"PIPER_{lang.upper()}_MODEL", "PIPER_MODEL"):
        if os.environ.get(var):
            return os.environ[var]
    dirs = [
        Path.home() / ".local/share/piper",
        Path.home() / ".local/share/piper/voices",
        Path.home() / "piper",
        Path("/usr/share/piper"),
        Path("/usr/share/piper/voices"),
    ]
    for d in dirs:
        if d.is_dir():
            for f in sorted(d.glob(f"*{lang}*.onnx")):
                return str(f)
    return None


def make_tts(lang, engine="auto"):
    """Выбирает движок озвучки: piper — по умолчанию, иначе espeak-ng."""
    piper = shutil.which("piper")
    model = find_piper_model(lang) if piper else None
    if engine in ("auto", "piper") and piper and model:
        return lambda text, out: synth_piper(text, out, model)
    if engine == "piper":
        sys.exit(f"piper: не найдена модель для языка {lang} "
                 f"(задайте PIPER_{lang.upper()}_MODEL)")
    if shutil.which("espeak-ng"):
        return lambda text, out: synth_espeak(text, out, lang)
    sys.exit("нет TTS: установите piper (с моделью) или espeak-ng")


# --- вспомогательные утилиты ---------------------------------------------- #

def run(cmd, **kwargs):
    print("+", " ".join(str(c) for c in cmd), file=sys.stderr)
    return subprocess.run([str(c) for c in cmd], check=True, **kwargs)


def duration(wav):
    """Длительность медиафайла в секундах через ffprobe."""
    out = subprocess.check_output(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration",
         "-of", "default=nw=1:nk=1", str(wav)])
    return float(out.decode().strip())


def fmt_ts(t):
    ms = int(round(t * 1000))
    h, ms = divmod(ms, 3_600_000)
    m, ms = divmod(ms, 60_000)
    s, ms = divmod(ms, 1000)
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


def wrap(text, width=42):
    words, lines, cur = text.split(), [], ""
    for w in words:
        if cur and len(cur) + len(w) + 1 > width:
            lines.append(cur)
            cur = w
        else:
            cur = (cur + " " + w).strip()
    if cur:
        lines.append(cur)
    return "\n".join(lines)


def write_srt(cues, path):
    """cues: список (start, stop, text) -> файл SRT."""
    out = []
    for n, (a, b, text) in enumerate(cues, 1):
        out.append(str(n))
        out.append(f"{fmt_ts(a)} --> {fmt_ts(b)}")
        out.append(wrap(text))
        out.append("")
    path.write_text("\n".join(out), encoding="utf-8")


def write_xspf(path, videos, title):
    """Плейлист XSPF (VLC) из списка видеофайлов."""
    tracks = []
    for v in videos:
        v = Path(v)
        tracks.append(
            "    <track>\n"
            f"      <title>{xml_escape(v.stem)}</title>\n"
            f"      <location>{xml_escape(v.resolve().as_uri())}</location>\n"
            "    </track>")
    doc = ('<?xml version="1.0" encoding="UTF-8"?>\n'
           '<playlist version="1" xmlns="http://xspf.org/ns/0/">\n'
           f"  <title>{xml_escape(title)}</title>\n"
           "  <trackList>\n" + "\n".join(tracks) + "\n  </trackList>\n"
           "</playlist>\n")
    Path(path).write_text(doc, encoding="utf-8")


# --- сборка видео ---------------------------------------------------------- #

def build_video(parts, out, srt_file):
    """Склеивает сегменты; при наличии вжигает субтитры, отдаёт MP4 для RuTube."""
    work = parts[0].parent
    listfile = work / "parts.txt"
    listfile.write_text(
        "".join(f"file '{p.as_posix()}'\n" for p in parts), encoding="utf-8")

    concat = work / "concat.mp4"
    run(["ffmpeg", "-y", "-f", "concat", "-safe", "0",
         "-i", listfile, "-c", "copy", concat])

    if srt_file and srt_file.exists():
        style = ("FontName=DejaVu Sans,FontSize=24,PrimaryColour=&H00FFFFFF,"
                 "Outline=2,OutlineColour=&H00000000,MarginV=60")
        try:
            run(["ffmpeg", "-y", "-i", concat, "-vf",
                 f"subtitles={srt_file.as_posix()}:force_style='{style}'",
                 *RUTUBE_VCODEC, *RUTUBE_ACODEC, *RUTUBE_MUX, out])
            return
        except subprocess.CalledProcessError:
            print("! фильтр subtitles недоступен, копирую без вжигания",
                  file=sys.stderr)
    # без субтитров: перемуксирование с moov-атомом в начале (faststart)
    run(["ffmpeg", "-y", "-i", concat, "-c", "copy", *RUTUBE_MUX, out])


def render_segment(blocks, index, md, lang, png, wav, part, dur):
    html_file = png.with_suffix(".html")
    html_file.write_text(build_html(blocks, index, md, lang), encoding="utf-8")
    render_png(html_file, png)
    run(["ffmpeg", "-y", "-loop", "1", "-i", png, "-i", wav,
         *RUTUBE_VCODEC, *RUTUBE_ACODEC, "-t", f"{dur:.3f}", part])


# --- точка входа ----------------------------------------------------------- #

def main():
    ap = argparse.ArgumentParser(description="Markdown -> озвученный видеослайд")
    ap.add_argument("input", nargs="?", help="исходный .md файл слайда")
    ap.add_argument("-o", "--output", help="выходной .mp4 (рядом с .md)")
    ap.add_argument("--playlist", help="собрать XSPF-плейлист из */video/*.mp4")
    ap.add_argument("--title", default="Схемотехника и Встраиваемые системы",
                    help="заголовок плейлиста XSPF")
    ap.add_argument("--lang", default="ru", help="язык озвучки/субтитров (ru/en)")
    ap.add_argument("--tts", default="auto", choices=["auto", "piper", "espeak"],
                    help="движок озвучки (auto: piper, иначе espeak)")
    ap.add_argument("--no-subs", action="store_true", help="не вжигать субтитры")
    ap.add_argument("--keep", action="store_true", help="не удалять рабочий каталог")
    ap.add_argument("--workdir", help="рабочий каталог (по умолчанию временный)")
    ap.add_argument("--png", help="отрендерить статичный слайд в PNG и выйти")
    args = ap.parse_args()

    # режим плейлиста: собрать XSPF из готовых видео
    if args.playlist:
        videos = sorted(Path(".").glob("**/video/*.mp4"))
        write_xspf(args.playlist, videos, args.title)
        print(f"OK {args.playlist} ({len(videos)} дорожек)")
        return

    if not args.input:
        ap.error("нужен входной .md файл или --playlist")

    md = Path(args.input)
    if not md.is_file():
        sys.exit(f"нет файла: {md}")

    blocks = parse_md(md.read_text(encoding="utf-8"))
    if not blocks:
        sys.exit("пустой слайд")

    # режим превью: один статичный PNG без озвучки
    if args.png:
        png = Path(args.png)
        png.parent.mkdir(parents=True, exist_ok=True)
        html_file = png.with_suffix(".html")
        html_file.write_text(build_html(blocks, None, md, args.lang),
                             encoding="utf-8")
        render_png(html_file, png)
        print(f"OK {png}")
        return

    out = (Path(args.output) if args.output
           else md.parent / "video" / (md.stem + ".mp4"))

    # сегменты = блоки с непустым текстом (остальные показываются статично)
    segments = [(i, b) for i, b in enumerate(blocks) if b.text]
    if not segments:
        sys.exit("нет текста для озвучки")

    work = Path(args.workdir) if args.workdir else Path(tempfile.mkdtemp("slide."))
    work.mkdir(parents=True, exist_ok=True)
    try:
        tts = make_tts(args.lang, args.tts)

        # 1) озвучка фрагментов + тайминги
        cues, t = [], 0.0
        for j, (_i, b) in enumerate(segments):
            wav = work / f"seg{j:03d}.wav"
            tts(b.text, wav)
            d = duration(wav)
            cues.append((t, t + d, b.text))
            t += d

        # 2) субтитры
        srt_file = work / f"subs.{args.lang}.srt"
        write_srt(cues, srt_file)

        # 3) кадры с подсветкой + сегменты видео
        parts = []
        for j, (i, _b) in enumerate(segments):
            png = md.parent / "png" / f"{md.stem}.{j:03d}.png"
            png.parent.mkdir(parents=True, exist_ok=True)
            wav = work / f"seg{j:03d}.wav"
            part = work / f"seg{j:03d}.mp4"
            render_segment(blocks, i, md, args.lang, png, wav, part, duration(wav))
            parts.append(part)

        # 4) финальная склейка
        out.parent.mkdir(parents=True, exist_ok=True)
        build_video(parts, out, None if args.no_subs else srt_file)
        print(f"OK {out} ({len(parts)} фрагм., {t:.1f} c)")
    finally:
        if not args.keep and not args.workdir:
            shutil.rmtree(work, ignore_errors=True)


if __name__ == "__main__":
    main()
