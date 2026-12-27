"""Exercise Cloudflare Worker and real Durable Object over localhost."""
import json, os, urllib.request, urllib.error
from websockets.sync.client import connect
BASE=os.environ.get('VELVET_TEST_URL','http://127.0.0.1:8787')
ORIGIN=BASE
def post(path,value,origin=ORIGIN):
    r=urllib.request.Request(BASE+'/api/'+path,data=json.dumps(value).encode(),headers={'Content-Type':'application/json','Origin':origin},method='POST')
    try:
        with urllib.request.urlopen(r,timeout=8) as f: return f.status,json.load(f)
    except urllib.error.HTTPError as e: return e.code,json.load(e)
def socket(code,role,token):
    return connect(BASE.replace('http','ws',1)+'/api/socket?room='+code+'&role='+role,origin=ORIGIN,subprotocols=['velvet.v1','auth.'+token],open_timeout=8)
def msg(sock):return json.loads(sock.recv(timeout=8))
def main():
    assert post('create',{},'https://evil.example')[0]==403
    status,s=post('create',{});assert status==200,s
    code=s['code']
    assert post('join',{'code':code})[0]==409
    with socket(code,'sender',s['token']) as snd:
        assert msg(snd)['type']=='connected'
        assert post('join',{'code':code,'key':'0'*64})[0]==404
        status,r=post('join',{'code':code,'key':s['invite']});assert status==200,r
        assert post('join',{'code':code})[0]==404
        with socket(code,'receiver',r['token']) as rec:
            assert msg(rec)['type']=='connected'
            assert msg(rec)['type']=='ready'
            assert msg(snd)['type']=='ready'
            snd.send(json.dumps({'type':'offer','sdp':'v=0\r\n'}));assert msg(rec)['type']=='offer'
            rec.send(json.dumps({'type':'answer','sdp':'v=0\r\n'}));assert msg(snd)['type']=='answer'
            assert post('ice',{'code':code,'role':'sender','token':r['token']})[0]==403
            rec.send(json.dumps({'type':'stat','outcome':'complete','bytes':12345}))
            rec.send(json.dumps({'type':'file','data':'refuse-file-payload'}))
            try:rec.recv(timeout=8);raise AssertionError('Invalid payload was not blocked')
            except Exception as e:
                assert '1008' in str(e),str(e)
    assert post('admin',{'token':'wrong'})[0]==403
    assert post('upload',{'file':'not-a-real-file'})[0]==404
    token=os.environ.get('VELVET_TEST_ADMIN_TOKEN')
    if token:
        status,metrics=post('admin',{'token':token});assert status==200,metrics;assert metrics['cloudFileBytes']==0 and metrics['done']>=1 and metrics['bytes']>=12345
    print('PASS: origin, pairing, invite, duplicate join, role-specific tokens, real WebSocket signaling and payload rejection')
if __name__=='__main__':main()
