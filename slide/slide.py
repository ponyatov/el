#!/usr/bin/env python3
# Генератор видеослайдов из Markdown (см. slide/README.md).
#
# Конвейер:
#   1. Markdown -> блоки (заголовки/пункты/абзацы/картинки)
#   2. каждый блок -> речевой фрагмент через TTS (piper или espeak-ng)
#   3. из длительностей фрагментов -> субтитры SRT
#   4. слайд рендерится в PNG на каждый фрагмент, активный блок подсвечен
#   5. PNG+аудио склеиваются через ffmpeg в вертикальное видео 1080x1920
#
# Требуется:
#   - python3
#   - ffmpeg + ffprobe
#   - TTS: piper (модель в $PIPER_RU_MODEL / $PIPER_EN_MODEL) или espeak-ng
#   - рендер HTML->PNG: chromium | chromium-browser | google-chrome | wkhtmltoimage
#
# Примеры:
#   slide/slide.py slide/0_Введение/1_Темы/1_Схемотехника.md -o /tmp/1.video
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

# --- вёрстка (см. slide/README.md) ----------------------------------------- #
WIDTH, HEIGHT = 1080, 1920          # пиксели, портрет под телефон
BG = "#222222"                       # тёмный фон
MIN_FONT_PX = 52                     # >= 3 мм при 1080 px / 64 мм

TEMPLATE = """<!doctype html>
<html lang="__LANG__">
<head>
<meta charset="utf-8">
<style>
  html, body { margin:0; padding:0; background:__BG__; color:#e8e8e8; }
  .slide {
    width:__W__px; height:__H__px; box-sizing:border-box;
    padding:96px 72px; display:flex; flex-direction:column;
    gap:32px; justify-content:center;
    font-family:'DejaVu Sans','Liberation Sans',sans-serif;
  }
  .blk { opacity:.30; }
  .blk.static { opacity:1; }
  .blk.active { opacity:1; }
  .blk.active * { color:#ffcc66; }
  h1 { font-size:104px; line-height:1.1; margin:0; }
  h2 { font-size:76px;  line-height:1.15; margin:0; }
  h3 { font-size:60px;  line-height:1.2;  margin:0; }
  h4, h5, h6 { font-size:52px; margin:0; }
  p  { font-size:56px; line-height:1.3; margin:0; }
  .li { font-size:56px; line-height:1.3; }
  .li::before { content:'\\2022 '; color:#888; }
  img { max-width:100%; max-height:520px; align-self:center; }
</style>
</head>
<body>
<div class="slide">
__BODY__
</div>
</body>
</html>
"""


class Block:
    """Один логический блок слайда: элемент вёрстки + текст для озвучки."""

    __slots__ = ("kind", "text", "src")

    def __init__(self, kind, text, src=None):
        self.kind = kind            # h1..h6 | li | p | img
        self.text = text            # очищенный текст (для TTS и субтитров)
        self.src = src              # путь картинки для kind == "img"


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
    text = re.sub(r"<[^>]+>", "", text)                        # html-теги
    return text.strip()


def parse_md(text):
    """Markdown -> список Block (заголовки, пункты, абзацы, картинки)."""
    blocks = []
    para = []

    def flush():
        if para:
            joined = " ".join(para).strip()
            if joined:
                blocks.append(Block("p", clean(joined)))
            para.clear()

    for raw in text.splitlines():
        line = raw.rstrip()
        stripped = line.strip()
        if not stripped or stripped.startswith("<!--"):
            flush()
            continue

        m = re.match(r"^(#{1,6})\s+(.*)$", stripped)
        if m:
            flush()
            blocks.append(Block(f"h{len(m.group(1))}", clean(m.group(2))))
            continue

        m = re.match(r"^!\[([^\]]*)\]\(([^)]+)\)$", stripped)
        if m:
            flush()
            blocks.append(Block("img", clean(m.group(1)), src=m.group(2)))
            continue

        m = re.match(r"^(?:[-*+]|\d+[.)])\s+(.*)$", stripped)
        if m:
            flush()
            blocks.append(Block("li", clean(m.group(1))))
            continue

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


def build_html(blocks, active, md, lang):
    """Собирает HTML слайда; блок `active` подсвечен, остальные приглушены."""
    items = []
    for i, b in enumerate(blocks):
        cls = "blk"
        if i == active:
            cls += " active"
        elif not b.text:
            cls += " static"                 # без озвучки — всегда виден
        if b.kind == "img":
            inner = (f'<img src="{resolve_src(b.src, md)}" '
                     f'alt="{html.escape(b.text)}">')
        else:
            tag = b.kind if re.fullmatch(r"h[1-6]", b.kind) else "p"
            inner = f"<{tag}>{html.escape(b.text)}</{tag}>"
        items.append(f'<div class="{cls}">{inner}</div>')

    return (TEMPLATE
            .replace("__LANG__", lang)
            .replace("__BG__", BG)
            .replace("__W__", str(WIDTH))
            .replace("__H__", str(HEIGHT))
            .replace("__BODY__", "\n".join(items)))


def render_png(html_file, out_png):
    """HTML -> PNG (chromium headless или wkhtmltoimage)."""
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


def make_tts(lang):
    """Выбирает движок озвучки: piper (если задана модель) иначе espeak-ng."""
    model = os.environ.get(f"PIPER_{lang.upper()}_MODEL")
    if shutil.which("piper") and model:
        return lambda text, out: synth_piper(text, out, model)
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


# --- сборка видео ---------------------------------------------------------- #

def build_video(parts, out, srt_file):
    """Склеивает сегменты и (при наличии) вжигает субтитры."""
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
                 "-c:a", "copy", out])
            return
        except subprocess.CalledProcessError:
            print("! фильтр subtitles недоступен, копирую без вжигания",
                  file=sys.stderr)
    shutil.copy(concat, out)


def render_segment(blocks, index, md, lang, png, wav, part, dur):
    html_file = png.with_suffix(".html")
    html_file.write_text(build_html(blocks, index, md, lang), encoding="utf-8")
    render_png(html_file, png)
    run(["ffmpeg", "-y", "-loop", "1", "-i", png, "-i", wav,
         "-c:v", "libx264", "-tune", "stillimage", "-pix_fmt", "yuv420p",
         "-r", "25", "-c:a", "aac", "-b:a", "192k", "-t", f"{dur:.3f}", part])


# --- точка входа ----------------------------------------------------------- #

def main():
    ap = argparse.ArgumentParser(description="Markdown -> озвученный видеослайд")
    ap.add_argument("input", help="исходный .md файл слайда")
    ap.add_argument("-o", "--output", help="выходной .video/.mp4 (рядом с .md)")
    ap.add_argument("--lang", default="ru", help="язык озвучки/субтитров (ru/en)")
    ap.add_argument("--no-subs", action="store_true", help="не вжигать субтитры")
    ap.add_argument("--keep", action="store_true", help="не удалять рабочий каталог")
    ap.add_argument("--workdir", help="рабочий каталог (по умолчанию временный)")
    args = ap.parse_args()

    md = Path(args.input)
    if not md.is_file():
        sys.exit(f"нет файла: {md}")
    out = Path(args.output) if args.output else md.with_suffix(".video")

    blocks = parse_md(md.read_text(encoding="utf-8"))
    if not blocks:
        sys.exit("пустой слайд")

    # сегменты = блоки с непустым текстом (остальные показываются статично)
    segments = [(i, b) for i, b in enumerate(blocks) if b.text]
    if not segments:
        sys.exit("нет текста для озвучки")

    work = Path(args.workdir) if args.workdir else Path(tempfile.mkdtemp("slide."))
    work.mkdir(parents=True, exist_ok=True)
    try:
        tts = make_tts(args.lang)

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
            png = work / f"seg{j:03d}.png"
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
