"""Verify masks in the native forward pass, including prefill and worker reuse."""
from granite import exe,model
import subprocess,json,struct

def decode(proc,edits,limit=2):
    prompt='<|start_of_role|>user<|end_of_role|>What are three ways to count apples?<|end_of_text|>\n<|start_of_role|>assistant<|end_of_role|>'
    proc.stdin.write((json.dumps(dict(prompt=prompt,limit=limit,edits=edits,reset=True))+'\n').encode())
    proc.stdin.flush()
    steps=[]
    while True:
        line=proc.stdout.readline()
        assert line, 'Worker stopped unexpectedly'
        data=json.loads(line)
        if data['kind']=='error':raise AssertionError(data)
        if data['kind']=='context':
            assert data['edits']==edits
        if data['kind']=='token':
            raw=proc.stdout.read(data['bytes'])
            assert len(raw)==data['bytes']
            stride=len(raw)//40
            layers=[struct.unpack_from('<13312e',raw,stride*i) for i in range(40)]
            steps.append((data,layers))
        if data['kind']=='end':return steps

def test():
    with subprocess.Popen([exe,model],stdin=subprocess.PIPE,stdout=subprocess.PIPE) as p:
        plain=decode(p,[])
        assert len(plain)==2
        layer=18
        head=12
        offset=5120
        neuron=max(range(8192),key=lambda n:abs(plain[0][1][layer][offset+n]))
        print('Neuron',neuron,plain[0][1][layer][offset+neuron],flush=True)
        masks=[dict(kind='head',layer=layer,index=head),dict(kind='neuron',layer=layer,index=neuron),dict(kind='layer',layer=layer)]
        for edits in [[masks[0]],[masks[1]],[masks[2]],masks[:2],[dict(kind='layer',layer=0),dict(kind='layer',layer=39)]]:
            steps=decode(p,edits)
            assert steps
            for data,layers in steps:
                for e in edits:
                    i=e['layer']
                    if e['kind']=='head':
                        off=2560+head*64
                        assert not any(layers[i][off:off+64])
                        assert any(layers[i][2560:off])
                    if e['kind']=='neuron':
                        assert not layers[i][offset+neuron]
                        assert any(layers[i][offset:])
                    if e['kind']=='layer':
                        assert not any(layers[i][2560:])
                        if i: assert layers[i][:2560]==layers[i-1][:2560]
            if edits[0]['layer']==layer:
                assert steps[0][1][layer-1]==plain[0][1][layer-1]
                assert steps[0][1][layer][:2560]!=plain[0][1][layer][:2560]
            assert steps[0][0]['lp']!=plain[0][0]['lp']
            print('OK',edits,steps[0][0]['piece'],steps[0][0]['lp'],flush=True)
        after=decode(p,[])
        assert plain==after, 'Worker did not restore the clean graph'
        print('OK restored identical unmasked results')
        p.stdin.close()
    assert p.returncode==0
if __name__=='__main__':test()
