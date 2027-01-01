# `mk/python.mk`

Локальная установка опциональна:

```Makefile
.PHONY: python
python: bin/python3 bin/pip3
bin/python3 bin/pip3:
	/usr/bin/python3 -m venv .
	bin/pip3 install -U pip
	bin/pip3 install -U -r requirements.txt
```
