# Генерация видеослайдов из Markdown (см. README.md)
#
#   make -C slide          # видео + превью-PNG + плейлист slide.m3u
#   make -C slide video    # только видео   (video/<имя>.mp4)
#   make -C slide png      # только превью  (png/<имя>.png)
#   make -C slide clean    # удалить сгенерированное
#
# Требуется: python3, ffmpeg/ffprobe, TTS (piper или espeak-ng),
# рендер HTML->PNG (google-chrome/chromium). См. apt.Debian.

GEN   = slide.py
LANG ?= ru
FIND  = find . -name '*.md' ! -name 'README.md' -print | sort

.PHONY: all video png m3u clean
all: m3u

# видео: <dir>/<имя>.md -> <dir>/video/<имя>.mp4
video:
	@$(FIND) | while IFS= read -r md; do \
	  d=$$(dirname "$$md"); b=$$(basename "$$md" .md); \
	  mkdir -p "$$d/video"; \
	  python3 $(GEN) "$$md" -o "$$d/video/$$b.mp4" --lang $(LANG); \
	done

# превью-слайд: <dir>/<имя>.md -> <dir>/png/<имя>.png
png:
	@$(FIND) | while IFS= read -r md; do \
	  d=$$(dirname "$$md"); b=$$(basename "$$md" .md); \
	  mkdir -p "$$d/png"; \
	  python3 $(GEN) "$$md" --png "$$d/png/$$b.png" --lang $(LANG); \
	done

# плейлист: порядок = порядок слайдов
m3u: video
	@find . -path '*/video/*.mp4' | sort | sed 's|^\./||' > slide.m3u

clean:
	find . -path '*/video/*.mp4' -delete
	find . -path '*/png/*.png' -delete
	rm -f slide.m3u
