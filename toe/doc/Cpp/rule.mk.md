# `mk/rule.mk`

```Makefile
CFLAGS += -std=c++17 -I$(CWD)/inc

bin/$(APP): $(C) $(H)
	$(CXX) $(CFLAGS) -o $@ $(C)
```
