import re, sys
src = open(sys.argv[1]).read()
scope = sys.argv[2]
src = re.sub(r'/\*.*?\*/', '', src, flags=re.S)
def scope_sel(sel):
    out = []
    for s in sel.split(','):
        s = s.strip()
        if not s: continue
        if s in (':root', 'html', 'body', 'html,body'): out.append(scope); continue
        s = re.sub(r'^(html|body)\b', '', s).strip()
        if s.startswith(':root'): s = s[5:].strip()
        out.append(f'{scope} {s}' if s else scope)
    return ','.join(out)
def walk(css):
    res, i, n = [], 0, len(css)
    while i < n:
        j = css.find('{', i)
        if j < 0: break
        head = css[i:j].strip()
        depth, k = 1, j + 1
        while depth and k < n:
            if css[k] == '{': depth += 1
            elif css[k] == '}': depth -= 1
            k += 1
        body = css[j+1:k-1]
        if head.startswith('@keyframes') or head.startswith('@font-face'):
            res.append(f'{head}{{{body}}}')
        elif head.startswith('@'):
            res.append(f'{head}{{{walk(body)}}}')
        else:
            res.append(f'{scope_sel(head)}{{{body}}}')
        i = k
    return ''.join(res)
out = walk(src)
out = out.replace("'Plus Jakarta Sans'", "'Plus Jakarta Sans Variable','Plus Jakarta Sans'").replace("'Bricolage Grotesque'", "'Bricolage Grotesque Variable','Bricolage Grotesque'")
out = out.replace('/assets/img/', './site/')
print('/* The website sign-in styles (resq-website public/assets/auth.css), scoped to .wa so they sit beside the portal styles. Regenerate with tools/scope_css.py when the website changes. */')
print(out)
