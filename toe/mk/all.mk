.PHONY: all run
all: bin/$(APP) $(F)
run: bin/$(APP) $(F)
	$^
