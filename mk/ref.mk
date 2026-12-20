RF += doc/toe/Алёхин_Электротехника_лабораторный_практикум.pdf
doc/toe/Алёхин_Электротехника_лабораторный_практикум.pdf:
	$(CURL) $@ http://www.toe-mirea.ru/download/file2.pdf

RF += ref/qucs/README.md
ref/qucs/README.md:
	$(GITREF) https://github.com/ra3xdh/qucs_s.git $(dir $@)
