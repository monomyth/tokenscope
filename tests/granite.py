"""Exercise the true Metal decoder with and without captured tensors."""
import subprocess, pathlib, json, struct, os
root=pathlib.Path(__file__).resolve().parents[1]
modeldir=pathlib.Path(os.environ.get('OLLAMA_MODELS',pathlib.Path.home()/'.ollama/models'))
manifest=json.loads((modeldir/'manifests/registry.ollama.ai/library/granite4.1/3b').read_text())
model=modeldir/'blobs'/next(t['digest'].replace(':','-') for t in manifest['layers'] if t['mediaType'].endswith('.model'))
exe=root/'live/target/granite/build/tokenscope-granite'
def run(measured):
    args=[str(exe),str(model)]+([] if measured else ['--plain'])
    tokens=[]
    with subprocess.Popen(args,stdin=subprocess.PIPE,stdout=subprocess.PIPE) as proc:
        for length in [1,10,320]:
            text='<|start_of_role|>user<|end_of_role|>'+'apples '*length+'Explain addition in one sentence.<|end_of_text|>\n<|start_of_role|>assistant<|end_of_role|>'
            proc.stdin.write((json.dumps(dict(prompt=text,limit=12))+'\n').encode())
            proc.stdin.flush()
            errs=[]
            while True:
                ln=proc.stdout.readline()
                if not ln: raise RuntimeError('Worker exited')
                data=json.loads(ln)
                if data['kind']=='error':raise RuntimeError(data)
                if data['kind']=='context':
                    print('prompt',len(data['ids']),flush=True)
                    ids=data['ids'];continue
                if data['kind']=='end':
                    print('time',data['ns']/1e6,'ms','max errs',max(errs, default=[]), flush=True)
                    break
                assert data['pos']==len(ids)-1 and data['input']==ids[-1]
                tokens.append((data['id'],data['lp']))
                if measured:
                    size=data['bytes']
                    raw=proc.stdout.read(size)
                    assert len(raw)==size==40*2*(2560*2+8192+40*len(ids))
                    errs.append([data['rowError'],data['addError']])
                    for l in [0,12,39]:
                        off=size//40*l+2*(2560*2+8192)
                        for h in range(40):
                            row=struct.unpack_from('<%de'%len(ids),raw,off+h*len(ids)*2)
                            assert min(row)>=0 and abs(sum(row)-1)<.002
                ids.append(data['id'])
        proc.stdin.close()
    assert proc.returncode==0
    return tokens
if __name__=='__main__':
    a,b=run(True),run(False)
    print('tokens',[t for t,p in a]);print('plain',[t for t,p in b])
    assert len(a)==len(b)>0 and [t for t,p in a]==[t for t,p in b]
    error=max(abs(p-q) for (_,p),(_,q) in zip(a,b))
    print('max absolute logprob difference',error)
    assert error<1e-5
