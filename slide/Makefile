# Генерация видеослайдов из Markdown (см. README.md)
#
#   make -C slide          # видео + плейлист slide.xspf
#   make -C slide video    # только видео   (<фрагмент>/video/<имя>.mp4)
#   make -C slide png      # только превью  (<фрагмент>/png/<имя>.png)
#   make -C slide clean    # удалить сгенерированное
#
# PNG/HTML и видео размещаются в общих для всего видеофрагмента каталогах
# <фрагмент>/png и <фрагмент>/video (напр. slide/0_Введение/png,
# slide/0_Введение/video), а не рядом с каждым .md-файлом слайда.
#
# Требуется: python3, ffmpeg/ffprobe, TTS (piper или espeak-ng),
# рендер HTML->PNG (google-chrome/chromium). См. apt.Debian.

GEN   = slide.py
SLIDE_LANG ?= ru
FIND  = find . -name '*.md' ! -name 'README.md' -print | sort
PIPER = ../bin/piper

TITLE ?= Схемотехника и встраиваемые системы

.PHONY: all video png playlist clean
all: playlist

# видео: <фрагмент>/<...>/<имя>.md -> <фрагмент>/video/<имя>.mp4
video:
	@$(FIND) | while IFS= read -r md; do \
	  python3 $(GEN) "$$md" --lang $(SLIDE_LANG); \
	done

# превью-слайд: <фрагмент>/<...>/<имя>.md -> <фрагмент>/png/<имя>.png
png:
	@$(FIND) | while IFS= read -r md; do \
	  python3 $(GEN) "$$md" --png --lang $(SLIDE_LANG); \
	done

# плейлисты: XSPF (VLC) + M3U, порядок = порядок слайдов
playlist: video
	python3 $(GEN) --playlist slide.xspf --title "$(TITLE)"
	@find . -path '*/video/*.mp4' | sort | sed 's|^\./||' > slide.m3u

clean:
	find . -path '*/video/*.mp4' -delete
	find . -path '*/video/*.srt' -delete
	find . -path '*/png/*.png' -delete
	find . -path '*/png/*.html' -delete
	rm -f slide.xspf slide.m3u
