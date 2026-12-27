# Генерация видеослайдов из Markdown (см. README.md)
#
#   make -C slide          # видео секций + плейлисты slide.xspf/slide.m3u
#   make -C slide video    # видео секции (<секция>/video/<секция>.mp4)
#   make -C slide png      # превью слайдов (<секция>/png/<имя>.png)
#   make -C slide vlc      # открыть плейлист slide.xspf в VLC
#   make -C slide clean    # удалить сгенерированное
#
# Плейлисты (slide.xspf, slide.m3u) содержат кириллицу и относительные пути
# и обновляются автоматически после каждой пересборки видео.
#
# Видео собирается по секциям: для каждого каталога первого уровня
# <секция> (напр. 0_Введение) в единый файл <секция>/video/<секция>.mp4
# включаются все слайды фрагментов <секция>/0_..., <секция>/1_... в порядке
# возрастания номера фрагмента. Текст озвучки в кадр не вжигается (только
# звуковая дорожка); субтитры сохраняются отдельным <секция>/video/*.srt.
#
# PNG/HTML и видео размещаются в общих для всей секции каталогах
# <секция>/png и <секция>/video (напр. slide/0_Введение/png,
# slide/0_Введение/video), а не рядом с каждым .md-файлом слайда.
#
# Требуется: python3, ffmpeg/ffprobe, TTS piper,
# рендер HTML->PNG (google-chrome/chromium). См. apt.Debian.

GEN   = slide.py
SLIDE_LANG ?= ru
FIND  = find . -name '*.md' ! -name 'README.md' -print | sort
PIPER = ../bin/piper

TITLE ?= Схемотехника и встраиваемые системы

# секции — каталоги первого уровня с числовым префиксом (0_Введение, ...)
SECTIONS = $(shell find . -maxdepth 1 -type d -name '[0-9]*' -printf '%f\n' | sort)

.PHONY: all video slides png playlist vlc clean
all: video

# видео секции: <секция>/0_.../, <секция>/1_.../ -> <секция>/video/<секция>.mp4
# после сборки автоматически обновляются плейлисты slide.xspf/slide.m3u
video:
	@for d in $(SECTIONS); do \
	  python3 $(GEN) --section "$$d" --lang $(SLIDE_LANG); \
	done
	@$(MAKE) --no-print-directory playlist

# видео отдельных слайдов: <секция>/<...>/<имя>.md -> <секция>/video/<имя>.mp4
slides:
	@$(FIND) | while IFS= read -r md; do \
	  python3 $(GEN) "$$md" --lang $(SLIDE_LANG); \
	done
	@$(MAKE) --no-print-directory playlist

# превью-слайд: <фрагмент>/<...>/<имя>.md -> <фрагмент>/png/<имя>.png
png:
	@$(FIND) | while IFS= read -r md; do \
	  python3 $(GEN) "$$md" --png --lang $(SLIDE_LANG); \
	done

# плейлисты: XSPF (VLC) + M3U — кириллица, относительные пути, порядок слайдов
playlist:
	@python3 $(GEN) --playlist slide.xspf --title "$(TITLE)"
	@find . -path '*/video/*.mp4' | sort | sed 's|^\./||' > slide.m3u
	@echo "OK slide.xspf slide.m3u"

# открыть плейлист в видеоплеере VLC
vlc: playlist
	@vlc slide.xspf &

# clean удаляет и каталоги кэша <секция>/work (wav, mp4-фрагменты, сигнатуры)
clean:
	find . -path '*/video/*.mp4' -delete
	find . -path '*/video/*.srt' -delete
	find . -path '*/png/*.png' -delete
	find . -path '*/png/*.html' -delete
	find . -type d -name work -prune -exec rm -rf {} +
	rm -f slide.xspf slide.m3u
