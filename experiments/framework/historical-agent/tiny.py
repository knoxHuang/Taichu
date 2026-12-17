import mlx_lm
from mlx_lm import load,generate
model,tok=load('weights')
def sample(s):
 p=tok.apply_chat_template([{'role':'user','content':s}],tokenize=False,enable_thinking=False,add_generation_prompt=True)
 return generate(model,tok,prompt=p,max_tokens=100,verbose=False)
if __name__=='__main__':
 for prompt in ['Output ONLY a JSON object with keys action, type, value. Format: {"action":"action_name","type":"slider","value":integer}. Available actions: gain (adjust preview brightness, 1-4), pack (compress file, 1-9). Make a brightness slider set to 3.','Only JSON. You can call either tool gain (adjust brightness 1-4) or pack (gzip compression 1-9). Create a slider to compress at level 6. Return {"action":"name","type":"slider","value":integer}.']:
  print(sample(prompt))
