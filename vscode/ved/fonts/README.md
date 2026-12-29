# `ved/fonts` — шрифты ГОСТ в поставке расширения (offline)

Шрифты **ГОСТ 2.304-81, тип А** входят в поставку расширения `ved` и
подключаются к окну рендера как локальные ресурсы webview — без обращения к
сети (offline).

## Состав

- [`gost-type-a-regular.woff2`](gost-type-a-regular.woff2) — прямое начертание;
- [`gost-type-a-slanted.woff2`](gost-type-a-slanted.woff2) — наклонное
  начертание (ГОСТ-стиль, используется как `font-style: italic`).

Исходные `.ttf` сконвертированы в `.woff2` (fontTools) для уменьшения размера
поставки; начертания сгруппированы в семейство `GOST Type A`.

## Источник и лицензия

- Проект: **Font.GOST2.304-81** — <https://github.com/Metrolog/Font.GOST2.304-81>
- Релиз: `v0.7.6` (`GOST2.304-81TypeA-Regular.ttf`,
  `GOST2.304-81TypeA-Slanted.ttf`)
- Автор: Sergey S. Betke (см. [`NOTICE`](NOTICE))
- Лицензия: **Apache License 2.0** (см. [`LICENSE`](LICENSE))

Шрифты распространяются на условиях Apache-2.0 и включены в поставку
расширения как есть; атрибуция приведена в файлах [`LICENSE`](LICENSE) и
[`NOTICE`](NOTICE).
