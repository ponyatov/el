CFLAGS += -std=c++17 -I$(CWD)/inc -I$(CWD)/tmp

bin/$(APP): $(C) $(H) $(CP) $(HP)
	$(CXX) $(CFLAGS) -o $@ $(C) $(CP)
tmp/%.lex.cpp: src/%.lex
	flex -o $@ $<
tmp/%.yacc.cpp: src/%.yacc
	bison -o $@ $<
