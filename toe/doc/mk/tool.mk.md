# `mk/tool.mk`

утилиты использованные в проекте

```Makefile
CURL   = curl -L -o
GITREF = git clone -o gh --depth 1
PY     = $(or $(wildcard bin/python3),/usr/bin/python3)
PIP    = $(or $(wildcard bin/pip3),/usr/bin/pip3)
PEPS   = E265,E501,E704,W503,W605
PEP    = $(or $(wildcard bin/autopep8),/usr/bin/autopep8) --ignore $(PEPS) -i
```
