# Генерация видеослайдов из Markdown (см. README.md)
#
#   make -C slide          # собрать все видео + плейлист slide.m3u
#   make -C slide video    # только видеофайлы
#   make -C slide clean    # удалить сгенерированное
#
# Требуется: python3, ffmpeg/ffprobe, TTS (piper или espeak-ng),
# рендер HTML->PNG (chromium или wkhtmltopdf). См. ../../apt.Debian.

GEN    = slide.py
LANG  ?= ru

# все слайды, кроме служебного README; пути относительны каталога slide/
MDS    := $(patsubst $(CURDIR)/%,%,$(shell find $(CURDIR) -name '*.md' ! -name 'README.md' | sort))
VIDEOS := $(MDS:.md=.video)

.PHONY: all video m3u clean
all: slide.m3u

video: $(VIDEOS)

# Markdown -> озвученный видеослайд (рядом с .md)
%.video: %.md $(GEN)
	python3 $(GEN) $< -o $@ --lang $(LANG)

# плейлист: по одному видео на строку, порядок = порядок слайдов
slide.m3u: $(VIDEOS)
	printf '%s\n' $^ > $@

clean:
	rm -f $(VIDEOS) slide.m3u
	find -regex .+.video$ -delete
