# скриптовый интерпретатор
## язык [[F]]

```
lib/
	$(APP).ini
	*.f
inc/
	*.h*
src/
	*.c*
	*.lex
	*.yacc
```
```sh
mkdir -p lib inc src
touch lib/$(APP).ini inc/$(APP).hpp src/$(APP).{cpp,lex,yacc}
```
