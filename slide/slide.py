#!../bin/python3
#
# Генератор видеослайдов из Markdown (см. slide/README.md).
#
# Конвейер:
#   1. Markdown -> блоки (заголовки/пункты/абзацы/картинки)
#   2. часть озвучки (после строки `---`) -> речевые фрагменты через TTS (piper)
#   3. из длительностей фрагментов -> субтитры SRT
#   4. слайд рендерится в PNG (статично при наличии `---`, иначе с подсветкой)
#   5. PNG+аудио склеиваются через ffmpeg в горизонтальное видео 1920x1080
#
# Формат слайда:
#   <разметка слайда>
#   ---
#   <текст озвучки: абзацы = отдельные аудиофрагменты/субтитры>
#   Строка `---` отделяет слайд от озвучки: слайд показывается статично,
#   озвучка идёт звуковой дорожкой. Без `---` весь файл — слайд, а его блоки
#   озвучиваются по очереди с подсветкой активного блока.
#
# Ссылки на фрагменты `nnn|`:
#   строка вида `nnn| <содержимое>` связывает блок слайда и абзац озвучки.
#   `nnn` — набор отдельных цифр (пробелы-разделители допускаются): `13|` =
#   {1,3}, `1 3|` = {1,3}, `01 3|` = {0,1,3}. Пока звучит абзац, подсвечиваются
#   все блоки слайда, чей набор фрагментов пересекается с набором абзаца.
#   Маркер `nnn|` снимается до разбора Markdown. Так как вставка маркера в
#   начало строки сдвигала весь блок вправо, у следующих строк того же блока
#   срезается столько же ведущих пробелов, сколько занял маркер.
#
# Требуется:
#   - python3
#   - ffmpeg + ffprobe
#   - TTS: piper (модель в $PIPER_RU_MODEL / $PIPER_EN_MODEL)
#   - рендер HTML->PNG: chromium | chromium-browser | google-chrome | wkhtmltoimage
#
# Примеры:
#   slide/slide.py slide/0_Введение/1_Темы/1_Схемотехника.md -o /tmp/1.mp4
#   slide/slide.py --section slide/0_Введение    # -> 0_Введение/video/0_Введение.mp4
#   slide/slide.py --section 0_Введение --subsection 1_Темы
#                                                # -> 0_Введение/1_Темы/video/1_Темы.mp4
#   slide/slide.py slide.md --lang en --keep
#   PIPER_RU_MODEL=/opt/piper/ru_RU-dmitri-medium.onnx slide/slide.py slide.md

import argparse
import hashlib
import html
import os
import re
import shutil
import subprocess
import sys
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
  /* неактивные фрагменты не затеняются: выделение — только подсветка фона.
     padding и margin (-16) компенсируют друг друга, поэтому фон заливает
     блок целиком и перекрывает gap между соседними строками одного
     фрагмента (32 = 16 + 16), не сдвигая текст и не меняя раскладку */
  .blk.active {
    background:rgba(255,204,102,.08);
    padding:16px; margin:-16px;
  }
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

    __slots__ = ("kind", "text", "src", "raw", "level", "frag")

    def __init__(self, kind, text, src=None, raw=None, level=0, frag=None):
        self.kind = kind            # h1..h6 | li | p | img
        self.text = text            # очищенный текст (для TTS и субтитров)
        self.src = src              # путь картинки для kind == "img"
        self.raw = text if raw is None else raw  # исходный inline-markdown
        self.level = level          # уровень вложенности списка (0 — верхний)
        self.frag = frag            # набор фрагментов `nnn|` (set) или None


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


# --- ссылки на фрагменты `n|` ---------------------------------------------- #

FRAG_RE = re.compile(r"^([\d ]*)\| ?")  # маркер `nnn|`: цифры/пробелы + `|` + пробел


def iter_frag_lines(text):
    """Разбивает текст на `(набор фрагментов | None, содержимое строки)`.

    Строка `nnn| <содержимое>` задаёт набор фрагментов озвучки и снимает
    маркер. `nnn` — это набор отдельных цифр (пробелы-разделители
    допускаются): `13|` = {1, 3}, `1 3|` = {1, 3}, `01 3|` = {0, 1, 3};
    пустой маркер (`    |`) даёт `None` — блок без ссылки на озвучку.
    Вставка маркера сдвигала весь блок Markdown вправо, поэтому у следующих
    строк того же блока (до пустой строки) срезается столько же ведущих
    пробелов, сколько занял маркер.
    """
    shift = 0
    for raw in text.splitlines():
        m = FRAG_RE.match(raw)
        if m:
            content = raw[m.end():]
            shift = m.end() if content.strip() else 0
            digits = {int(c) for c in m.group(1) if c.isdigit()}
            yield (digits or None), content
            continue
        if not raw.strip():             # пустая строка закрывает блок
            shift = 0
            yield None, raw
            continue
        if shift:                       # компенсация сдвига от вставки маркера
            lead = len(raw) - len(raw.lstrip(" "))
            yield None, raw[min(shift, lead):]
        else:
            yield None, raw


def parse_md(text):
    """Markdown -> список Block (заголовки, пункты, абзацы, картинки).

    Ссылки на фрагменты `nnn|` (см. `iter_frag_lines`) сохраняются в
    `Block.frag` (набор цифр-фрагментов) и используются для подсветки блока
    во время звучания абзацев озвучки с пересекающимся набором.

    Отступ пункта списка задаёт уровень вложенности: `    - child` внутри
    `- parent` рендерится вложенным пунктом (см. `Block.level`).
    """
    blocks = []
    para = []
    para_frag = None
    indents = []                    # стек ширин отступов открытых уровней

    def flush():
        nonlocal para_frag
        if para:
            joined = " ".join(para).strip()
            if joined:
                blocks.append(Block("p", clean(joined), raw=joined,
                                    frag=para_frag))
            para.clear()
        para_frag = None

    for frag, raw in iter_frag_lines(text):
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
                                raw=m.group(2), frag=frag))
            continue

        m = re.match(r"^!\[([^\]]*)\]\(([^)]+)\)$", stripped)
        if m:
            flush()
            indents.clear()
            blocks.append(Block("img", clean(m.group(1)), src=m.group(2),
                                raw=m.group(1), frag=frag))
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
                                level=len(indents) - 1, frag=frag))
            continue

        indents.clear()             # обычный абзац прерывает список
        if not para:
            para_frag = frag
        para.append(stripped)

    flush()
    return blocks


# --- разделение слайда и озвучки ------------------------------------------- #

NARRATION_SEP = re.compile(r"^\s*-{3,}\s*$")   # строка-разделитель `---`


def split_source(text):
    """Делит исходник на часть слайда и часть озвучки по строке `---`.

    Возвращает `(slide_text, narration_text)`. Если разделителя нет,
    `narration_text is None` — весь файл считается слайдом, а его блоки
    озвучиваются по очереди с подсветкой.
    """
    lines = text.splitlines()
    for i, line in enumerate(lines):
        if NARRATION_SEP.match(line):
            return "\n".join(lines[:i]), "\n".join(lines[i + 1:])
    return text, None


def parse_narration(text):
    """Часть озвучки -> список `(набор фрагментов | None, текст)`.

    Абзацы (по пустым строкам) — отдельные речевые фрагменты. Ведущая ссылка
    `nnn|` задаёт набор фрагментов слайда, подсвечиваемых во время звучания
    этого абзаца (каждая цифра — отдельный фрагмент: `13|` = {1, 3}); без
    ссылки подсветки нет. Ведущий маркер списка (`- `) в текст озвучки не
    попадает.
    """
    frags, para = [], []
    para_frag = None
    for frag, line in iter_frag_lines(text):
        stripped = line.strip()
        if not stripped or stripped.startswith("<!--"):
            if para:
                frags.append((para_frag, narration_text(para)))
                para.clear()
                para_frag = None
        else:
            if not para:
                para_frag = frag
            para.append(stripped)
    if para:
        frags.append((para_frag, narration_text(para)))
    return [(f, t) for f, t in frags if t]


def narration_text(para):
    """Текст абзаца озвучки: без Markdown и без ведущего маркера списка."""
    return re.sub(r"^[-*+]\s+", "", clean(" ".join(para)))


# --- вёрстка HTML и рендер PNG -------------------------------------------- #

def fragment_dir(md):
    """Каталог видеофрагмента — первый уровень под корнем `slide/`.

    Каталоги `png/` и `video/` общие для всего видеофрагмента и лежат на его
    верхнем уровне (напр. `slide/0_Введение/png`, `slide/0_Введение/video`),
    а не рядом с каждым отдельным `.md`-файлом слайда.
    """
    md = Path(md).resolve()
    root = Path(__file__).resolve().parent
    try:
        rel = md.relative_to(root)
    except ValueError:                      # .md вне корня slide/
        return md.parent
    return root / rel.parts[0] if len(rel.parts) > 1 else md.parent


def _natkey(name):
    """Ключ естественной сортировки имени: числа сравниваются как числа."""
    return [(0, int(t)) if t.isdigit() else (1, t.lower())
            for t in re.split(r"(\d+)", name) if t]


def section_slides(section):
    """Слайды секции `A` в порядке фрагментов `A/0_...`, `A/1_...`.

    Собирает `.md` (и файлы без расширения) рекурсивно, сортируя по
    числовым префиксам компонентов пути: сначала номер фрагмента
    (`0_`, `1_`, ...), затем порядок слайда внутри фрагмента.
    """
    section = Path(section)
    out = []
    for p in section.rglob("*"):
        if not p.is_file() or p.name.startswith("."):
            continue
        if p.name.lower() == "readme.md":
            continue
        if p.suffix.lower() not in ("", ".md"):
            continue
        rel = p.relative_to(section)
        if rel.parts and rel.parts[0] in ("png", "video"):
            continue
        out.append(p)
    out.sort(key=lambda p: [_natkey(x) for x in p.relative_to(section).parts])
    return out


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
    """Собирает HTML слайда.

    Блоки, чей набор фрагментов `b.frag` пересекается с набором активного
    абзаца `active`, выделяются подсветкой фона; оформление остального слайда
    не меняется. При `active is None` виден весь слайд без подсветки.
    """
    items = []
    for b in blocks:
        cls = "blk"
        if not b.text or active is None or not b.frag:
            cls += " static"                 # превью / без ссылки — всегда виден
        elif b.frag & active:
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


# --- TTS (piper) ----------------------------------------------------------- #

def find_piper():
    """Путь к piper: из PATH, иначе из репозитория (`bin/piper`)."""
    exe = shutil.which("piper")
    if exe:
        return exe
    local = Path(__file__).resolve().parent.parent / "bin" / "piper"
    return str(local) if local.is_file() else None


def synth_piper(text, out_wav, model, exe="piper"):
    run([exe, "--model", model, "--output_file", str(out_wav)],
        input=text.encode("utf-8"))


def find_piper_model(lang):
    """Ищет .onnx-модель piper: env-переменная, имя голоса или стандартные каталоги."""
    for var in (f"PIPER_{lang.upper()}_MODEL", "PIPER_MODEL"):
        if os.environ.get(var):
            return os.environ[var]
    # имя голоса (напр. dmitri — мужской) можно задать явно:
    #   PIPER_RU_VOICE=dmitri  или общий PIPER_VOICE=dmitri
    voice = (os.environ.get(f"PIPER_{lang.upper()}_VOICE")
             or os.environ.get("PIPER_VOICE"))
    dirs = [
        Path.home() / ".local/share/piper",
        Path.home() / ".local/share/piper/voices",
        Path.home() / "piper",
        Path("/usr/share/piper"),
        Path("/usr/share/piper/voices"),
    ]
    for d in dirs:
        if not d.is_dir():
            continue
        if voice:
            for f in sorted(d.glob(f"*{voice}*.onnx")):
                return str(f)
        for f in sorted(d.glob(f"*{lang}*.onnx")):
            return str(f)
    return None


class TTS:
    """Озвучка через piper с ключом кэша (голос, модель, исполняемый файл)."""

    def __init__(self, exe, model):
        self.exe = exe
        self.model = model
        self.key = signature("piper", exe, model)

    def __call__(self, text, out):
        synth_piper(text, out, self.model, self.exe)


def make_tts(lang):
    """Озвучка только через piper (офлайн)."""
    exe = find_piper()
    if not exe:
        sys.exit("нет piper: установите piper или положите исполняемый "
                 "файл в bin/piper")
    model = find_piper_model(lang)
    if not model:
        sys.exit(f"piper: не найдена модель для языка {lang} "
                 f"(задайте PIPER_{lang.upper()}_MODEL)")
    return TTS(exe, model)


# --- вспомогательные утилиты ---------------------------------------------- #

def signature(*parts):
    """Ключ кэша: SHA-1 от строковых представлений входных данных."""
    h = hashlib.sha1()
    for p in parts:
        h.update(str(p).encode("utf-8"))
        h.update(b"\x00")
    return h.hexdigest()


def tmp_dir(base):
    """Постоянный каталог кэша промежуточных файлов рядом с фрагментом/секцией."""
    return Path(base) / "tmp"


def sig_path(path):
    """Путь файла сигнатуры рядом с кэшируемым файлом (`<файл>.sig`)."""
    return Path(path).parent / (Path(path).name + ".sig")


def cached(path, key):
    """True, если `path` существует и его сигнатура совпадает с `key`."""
    sig = sig_path(path)
    return path.exists() and sig.exists() and sig.read_text() == key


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
    """Плейлист XSPF (VLC) из списка видеофайлов.

    Пути `<location>` — относительные (относительно самого плейлиста) и в
    кириллице без percent-кодирования, напр. `0_Введение/video/0_Введение.mp4`.
    """
    path = Path(path)
    base = path.parent.resolve()
    tracks = []
    for v in videos:
        v = Path(v)
        try:
            loc = Path(os.path.relpath(v.resolve(), base)).as_posix()
        except ValueError:              # разные диски/корни
            loc = v.as_posix()
        tracks.append(
            "    <track>\n"
            f"      <title>{xml_escape(v.stem)}</title>\n"
            f"      <location>{xml_escape(loc)}</location>\n"
            "    </track>")
    doc = ('<?xml version="1.0" encoding="UTF-8"?>\n'
           '<playlist version="1" xmlns="http://xspf.org/ns/0/">\n'
           f"  <title>{xml_escape(title)}</title>\n"
           "  <trackList>\n" + "\n".join(tracks) + "\n  </trackList>\n"
           "</playlist>\n")
    path.write_text(doc, encoding="utf-8")


# --- сборка видео ---------------------------------------------------------- #

def build_video(parts, out, srt_file):
    """Склеивает сегменты; при наличии вжигает субтитры, отдаёт MP4 для RuTube."""
    tmp = parts[0].parent
    listfile = tmp / "parts.txt"
    listfile.write_text(
        "".join(f"file '{p.as_posix()}'\n" for p in parts), encoding="utf-8")

    concat = tmp / "concat.mp4"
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


def still_video(png, wav, part, dur):
    """Из статичного PNG и аудио собирает видеофрагмент заданной длительности."""
    run(["ffmpeg", "-y", "-loop", "1", "-i", png, "-i", wav,
         *RUTUBE_VCODEC, *RUTUBE_ACODEC, "-t", f"{dur:.3f}", part])


def process_slide(md, lang, tmp, tts, name):
    """Готовит видеофрагменты одного слайда `.md`.

    Возвращает `(parts, cues, total)`: список сегментов `.mp4` в порядке
    показа, субтитры `(start, stop, text)` в локальном времени слайда и его
    суммарную длительность (с).

    - есть `---`: озвучка = абзацы после `---`; абзац с набором фрагментов
      `nnn|` подсвечивает блоки слайда с пересекающимся набором, без ссылок
      слайд статичен;
    - нет  `---`: блоки слайда озвучиваются по очереди с подсветкой.

    Промежуточные файлы (`tmp/*.wav`, `tmp/*.mp4`) и кадры (`png/*.png`)
    кэшируются по сигнатурам входных данных: если слайд, голос и параметры
    кодирования не изменились, TTS, рендер и перекодирование пропускаются.
    """
    slide_text, narr_text = split_source(md.read_text(encoding="utf-8"))
    blocks = parse_md(slide_text)
    if not blocks:
        return [], [], 0.0

    if narr_text is not None:
        segs = parse_narration(narr_text)          # [(набор фрагментов|None, текст)]
    else:
        segs = [({i}, b.text) for i, b in enumerate(blocks) if b.text]
        for i, b in enumerate(blocks):             # блок = фрагмент по порядку
            if b.frag is None:
                b.frag = {i}
    if not segs:
        return [], [], 0.0

    # слайд статичен, если ни один абзац озвучки не ссылается на блок
    static = all(frag is None for frag, _ in segs)

    pngdir = fragment_dir(md) / "png"
    pngdir.mkdir(parents=True, exist_ok=True)
    cues, parts, t = [], [], 0.0

    # параметры кодирования входят в ключ кэша видеофрагмента
    enc_key = signature(*RUTUBE_VCODEC, *RUTUBE_ACODEC)
    # статичный слайд рендерится один раз и переиспользуется всеми фрагментами
    static_html = build_html(blocks, None, md, lang) if static else None

    for j, (frag, text) in enumerate(segs):
        wav = tmp / f"{name}.{j:03d}.wav"
        part = tmp / f"{name}.{j:03d}.mp4"
        png = (pngdir / f"{name}.png" if static
               else pngdir / f"{name}.{j:03d}.png")
        html_doc = (static_html if static
                    else build_html(blocks, frag, md, lang))

        # озвучка: пропускаем TTS, если текст и голос не изменились
        wkey = signature(text, tts.key)
        if not cached(wav, wkey):
            tts(text, wav)
            sig_path(wav).write_text(wkey)
        d = duration(wav)

        # кадр: пропускаем рендер, если разметка слайда не изменилась
        pkey = signature(html_doc)
        if not cached(png, pkey):
            html_file = png.with_suffix(".html")
            html_file.write_text(html_doc, encoding="utf-8")
            render_png(html_file, png)
            sig_path(png).write_text(pkey)

        # видеофрагмент: пропускаем кодирование, если кадр и звук не изменились
        mkey = signature(pkey, wkey, f"{d:.3f}", enc_key)
        if not cached(part, mkey):
            still_video(png, wav, part, d)
            sig_path(part).write_text(mkey)

        cues.append((t, t + d, text))
        parts.append(part)
        t += d
    return parts, cues, t


def build_section(section, lang):
    """Собирает единое видео секции `A/video/A.mp4`.

    Включает все слайды фрагментов `A/0_...`, `A/1_...` в порядке возрастания
    номера фрагмента. Текст озвучки в кадр не вжигается — он идёт только
    звуковой дорожкой (субтитры сохраняются отдельным `.srt`).

    Промежуточные файлы кэшируются в `A/tmp`, поэтому неизменённые слайды
    не переозвучиваются и не перекодируются при повторной сборке.
    """
    section = Path(section).resolve()
    mds = section_slides(section)
    if not mds:
        print(f"! пропуск: нет слайдов в секции {section}", file=sys.stderr)
        return

    out = section / "video" / (section.name + ".mp4")
    tmp = tmp_dir(section)                 # постоянный каталог кэша
    tmp.mkdir(parents=True, exist_ok=True)

    tts = make_tts(lang)
    parts, cues, t = [], [], 0.0
    for k, md in enumerate(mds):
        name = f"{k:02d}_{md.stem}"
        sp, sc, sd = process_slide(md, lang, tmp, tts, name)
        cues.extend((a + t, b + t, txt) for a, b, txt in sc)
        parts.extend(sp)
        t += sd
    if not parts:
        sys.exit(f"нет текста для озвучки в секции: {section}")

    out.parent.mkdir(parents=True, exist_ok=True)
    srt_file = out.parent / f"{out.stem}.{lang}.srt"
    write_srt(cues, srt_file)
    # текст озвучки НЕ вжигается в кадр (subs=None) — только внешний .srt
    build_video(parts, out, None)
    print(f"OK {out} ({len(parts)} фрагм., {t:.1f} c)")


# --- точка входа ----------------------------------------------------------- #

def main():
    ap = argparse.ArgumentParser(description="Markdown -> озвученный видеослайд")
    ap.add_argument("input", nargs="?", help="исходный .md файл слайда")
    ap.add_argument("-o", "--output",
                    help="выходной .mp4 (по умолчанию <фрагмент>/video/<имя>.mp4)")
    ap.add_argument("--playlist", help="собрать XSPF-плейлист из */video/*.mp4")
    ap.add_argument("--title", default="Схемотехника и Встраиваемые системы",
                    help="заголовок плейлиста XSPF")
    ap.add_argument("--lang", default="ru", help="язык озвучки/субтитров (ru/en)")
    ap.add_argument("--section", metavar="DIR",
                    help="собрать единое видео секции <DIR>/video/<имя>.mp4 "
                         "из фрагментов <DIR>/0_..., <DIR>/1_...")
    ap.add_argument("--subsection", metavar="SUB",
                    help="подкаталог внутри --section: собирается единое видео "
                         "<DIR>/<SUB>/video/<SUB>.mp4 из слайдов <DIR>/<SUB>")
    ap.add_argument("--subs", action="store_true",
                    help="вжигать субтитры (текст озвучки) в кадр; по умолчанию "
                         "текст озвучки идёт только звуковой дорожкой")
    ap.add_argument("--keep", action="store_true",
                    help="оставить рабочий каталог (файлы кэша сохраняются "
                         "и по умолчанию — не удаляются)")
    ap.add_argument("--png", nargs="?", const=True, default=None,
                    help="отрендерить статичный слайд в PNG и выйти "
                         "(необязательный путь, по умолчанию "
                         "<фрагмент>/png/<имя>.png)")
    args = ap.parse_args()

    # режим плейлиста: собрать XSPF из готовых видео
    if args.playlist:
        videos = sorted(Path(".").glob("**/video/*.mp4"))
        write_xspf(args.playlist, videos, args.title)
        print(f"OK {args.playlist} ({len(videos)} дорожек)")
        return

    # режим секции: единое видео <секция>/video/<секция>.mp4
    if args.subsection and not args.section:
        ap.error("--subsection задаётся вместе с --section")
    if args.section:
        section = Path(args.section)
        if args.subsection:
            section = section / args.subsection
        build_section(section, args.lang)
        return

    if not args.input:
        ap.error("нужен входной .md файл, --section или --playlist")

    md = Path(args.input)
    if not md.is_file():
        sys.exit(f"нет файла: {md}")

    # режим превью: один статичный PNG без озвучки
    if args.png:
        slide_text, _ = split_source(md.read_text(encoding="utf-8"))
        blocks = parse_md(slide_text)
        if not blocks:
            sys.exit("пустой слайд")
        png = (fragment_dir(md) / "png" / (md.stem + ".png")
               if args.png is True else Path(args.png))
        png.parent.mkdir(parents=True, exist_ok=True)
        html_file = png.with_suffix(".html")
        html_file.write_text(build_html(blocks, None, md, args.lang),
                             encoding="utf-8")
        render_png(html_file, png)
        print(f"OK {png}")
        return

    out = (Path(args.output) if args.output
           else fragment_dir(md) / "video" / (md.stem + ".mp4"))

    # постоянный каталог кэша: промежуточные файлы не удаляются, чтобы
    # неизменённые слайды не переозвучивались и не перекодировались
    tmp = Path(args.workdir) if args.workdir else tmp_dir(fragment_dir(md))
    tmp.mkdir(parents=True, exist_ok=True)

    tts = make_tts(args.lang)
    parts, cues, t = process_slide(md, args.lang, tmp, tts, md.stem)
    if not parts:
        sys.exit("нет текста для озвучки")

    # субтитры — отдельным файлом рядом с видео (<имя>.<язык>.srt)
    out.parent.mkdir(parents=True, exist_ok=True)
    srt_file = out.parent / f"{out.stem}.{args.lang}.srt"
    write_srt(cues, srt_file)

    # текст озвучки вжигается только по явному --subs
    build_video(parts, out, srt_file if args.subs else None)
    print(f"OK {out} ({len(parts)} фрагм., {t:.1f} c)")


if __name__ == "__main__":
    main()
