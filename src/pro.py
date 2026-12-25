# generated @.codesource/skills/kicad/kicad_pro.grammar

import lark

parser = lark.Lark('''
''')

def dump(filename):
    assert(re.match(r'.+\.kicad_pro$',filename))
    with open(filename, 'r') as pro:
        print (parser.parse(pro.read()))

import sys
if __name__ == '__main__':
    dump(sys.argv[1])
