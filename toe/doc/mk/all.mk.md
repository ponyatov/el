# `mk/all.mk`

```Makefile
.PHONY: all run
all: bin/$(APP)
run: bin/$(APP) $(F)
	$^
```
