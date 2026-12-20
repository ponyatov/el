# TINA
## TI

(c) [[DesignSoft]] & [[Texas Instruments]]

- https://www.designsoftware.com/home/demos/demo_tina.php
- https://www.youtube.com/@TinaDesignSuite

## 7.0

## 8

![[bib#TINA]]

## 9

- https://www.rlocman.ru/forum/showthread.php?t=15584&srsltid=AY6E960GJ7hczX-N0HXnV-0nw-sjph0HkIdnZ7-6GTL_w2TqnqRwispS
- https://radio-hobby.org/modules/tdmdownloads/singlefile.php?lid=102

![TINA9](https://radio-hobby.org/uploads/tdmdownloads/images/shots/downloads_53270cc6e203c.jpg)

[[Texas Instruments]] Incorporated (TI) (NYSE:TXN) представила **[[TINA#9|TINA-TI 9]]**, мощный инструмент для разработки аналоговых устройств и моделирования на основе процессора [[SPICE]]. В последней версии бесплатного программного обеспечения скорость обработки увеличена в 5 раз по сравнению с версией [[TINA#7.0]]. С этой версией инженеры могут разрабатывать, тестировать и устранять неисправности широкого спектра базовых и усовершенствованных аналоговых схем, включая сложные архитектуры, без каких-либо ограничений по количеству узлов или устройств. Кроме того, в TINA-TI 9 предусмотрена поддержка всех моделей на основе [[SPICE]]-симулятора, что делает моделирование проектов простым, как никогда. TINA-TI 9 доступна на упрощенном и традиционном китайском языке, а также на японском, русском и английском языках.  

**Основные функции и преимущества программы TINA-TI 9**  
  
Поддержка многоядерных процессоров и использование оптимизированного SPICE-симулятора позволяют осуществлять моделирование с помощью TINA-TI 9 в 5 раз быстрее.  

Разработчики имеют возможность импортировать любую модель SPICE и легко моделировать свои проекты в TINA-TI 9.  

TINA-TI 9.1 содержит более 500 моделей компонентов и справочных проектов, включая более 130 новых моделей компонентов питания. Возможность использования большого количества моделей и высокая скорость моделирования TINA-TI 9.1 дают разработчикам возможность сократить время вывода своей разработки на рынок.  

TINA-TI 9 обеспечивает возможность любого базового анализа DC, анализа переходных процессов и частотных характеристик SPICE-симулятора, а также расширенные возможности последующей обработки, которые позволяют пользователю корректировать результаты. Виртуальные инструменты дают пользователям возможность выбирать формы кривой входного сигнала и проверять напряжение и формы кривой узлов схем.

## 12

### install

- [Linux version](https://demo.designsoft.biz/tina/Tina120ZhZh.trafrdehuJaptRues.tar.gz)
- [install guide](https://demo.designsoft.biz/tina/TINA%20installation%20guide%20for%20Linux.pdf)

`mk/version.mk`

```Makefile
TINA_VER = 120
```

`mk/gz.mk`

```Makefile
TINA_GZ  = Tina$(TINA_VER)ZhZh.trafrdehuJaptRues.tar.gz
TINA_URL = https://demo.designsoft.biz/tina/$(TINA_GZ)
TINA_PDF = TINA_installation_guide_for_Linux.pdf
TINA_DOC = https://demo.designsoft.biz/tina/$(subst _,%20,$(TINA_PDF))
GZ += tmp/$(TINA_GZ) doc/tina/$(TINA_PDF)

tmp/$(TINA_GZ):
	$(CURL) $@ $(TINA_URL)

tina_doc: doc/tina/$(TINA_PDF)
doc/tina/$(TINA_PDF):
	$(CURL) $@ $(TINA_DOC)
```

`mk/install.mk`

```Makefile
.PHONY: wine
wine: $(HOME)/.wine/system.reg
$(HOME)/.wine/system.reg:
	winecfg /v win7

.PHONY: tina
tina: $(TMP)/tina_setup/setup wine
	cd $(dir $<) ; ./setup
$(TMP)/tina_setup/setup: tmp/$(TINA_GZ)
	cd $(dir $@).. ; tar zx < $(CWD)/$<
```

```sh
~/el$ make tina
```

- Language: `English (US)`
- User: `user`
- Company Name: `home`
- Destination Folder: `C:\TINA`
- Folders
	- Settings: `Z:\home\dponyatov\el\tina\settings`
	- Private Catalog: `Z:\home\dponyatov\el\tina\catalog\private`
	- Shared Catalog: `Z:\home\dponyatov\el\tina\catalog\shared`
	- Temporary: `Z:\home\dponyatov\tmp\tina`
- Schematic symbol set: `European (DIN)`

### Запуск

```sh
$ wine tina
```

## 16
