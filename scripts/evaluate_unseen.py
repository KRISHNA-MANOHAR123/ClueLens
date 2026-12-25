"""Test base, old adapter and v2 on puzzle wording that v2 never trained on."""
import json, random, re

P = '/content/drive/MyDrive/cluelens_project'
NAMES = ['Ravi', 'Meena', 'Kiran', 'Latha', 'Imran', 'Joseph', 'Nisha', 'Tara']
ORD = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth']


def make_tests(n=50):
    rng = random.Random(31)
    tests = []
    for _ in range(n):  # "left of" clues, counted from the right
        row = rng.sample(NAMES, 5)
        clues = [f"{row[i]} is just to the left of {row[i+1]}." for i in range(4)]
        rng.shuffle(clues)
        k = rng.randrange(5)
        tests.append(('Reworded seating', f"Five friends stand in a line facing north. {' '.join(clues)} "
                      f"Who is {ORD[k]} from the right end?", row[::-1][k]))
    for _ in range(n):  # six people
        row = rng.sample(NAMES, 6)
        clues = [f"{row[i+1]} sits immediately to the right of {row[i]}." for i in range(5)]
        rng.shuffle(clues)
        k = rng.randrange(6)
        tests.append(('Six-person seating', f"Six people sit in a row facing north. {' '.join(clues)} "
                      f"Who sits {ORD[k]} from the left?", row[k]))
    for _ in range(n):  # decreasing series
        d, a = rng.randint(3, 19), rng.randint(300, 900)
        s = [a - d*i for i in range(6)]
        tests.append(('Decreasing series', f"What comes next in this sequence? {', '.join(map(str, s[:5]))}",
                      str(s[5])))
    for _ in range(n):  # two interleaved series
        a, b, d, e = rng.randint(2, 30), rng.randint(40, 90), rng.randint(2, 9), rng.randint(2, 9)
        s = [x for i in range(4) for x in (a + d*i, b + e*i)]
        tests.append(('Alternating series', f"What comes next in this sequence? {', '.join(map(str, s[:7]))}",
                      str(s[7])))
    return tests


def correct(text, gold):
    if 'ANSWER:' not in text:
        return False
    ans = text.split('ANSWER:')[-1].replace(',', '')
    found = re.findall(r'\b(?:%s)\b' % '|'.join(NAMES), ans) if gold in NAMES else re.findall(r'-?\d+', ans)
    return bool(found) and found[-1] == gold


def main():
    import torch
    from peft import PeftModel
    from transformers import AutoModelForCausalLM, AutoTokenizer

    old, new = P + '/reasoning', P + '/reasoning_v2'
    name = json.load(open(old + '/adapter_config.json'))['base_model_name_or_path']
    system = ("Solve the exam reasoning puzzle. Reply with exactly these headings, "
              "each on its own line: FACTS:, GOAL:, MODEL:, STEPS:, CHECK:, ANSWER:")
    tok = AutoTokenizer.from_pretrained(name)
    tok.padding_side = 'left'
    if tok.pad_token is None:
        tok.pad_token = tok.eos_token
    base = AutoModelForCausalLM.from_pretrained(name, torch_dtype=torch.float16).to('cuda')
    model = PeftModel.from_pretrained(base, old, adapter_name='old')
    model.load_adapter(new, adapter_name='v2')
    model.eval()
    tests = make_tests()

    def run():
        out = []
        for i in range(0, len(tests), 20):
            texts = [tok.apply_chat_template(
                [{'role': 'system', 'content': system}, {'role': 'user', 'content': q}],
                tokenize=False, add_generation_prompt=True, enable_thinking=False)
                for _, q, _ in tests[i:i+20]]
            x = tok(texts, return_tensors='pt', padding=True).to('cuda')
            with torch.inference_mode():
                y = model.generate(**x, max_new_tokens=600, do_sample=False)
            out += tok.batch_decode(y[:, x.input_ids.shape[1]:], skip_special_tokens=True)
            print(len(out), '/', len(tests))
        return out

    with model.disable_adapter():
        outputs = {'Base': run()}
    for label in ('old', 'v2'):
        model.set_adapter(label)
        outputs[label] = run()

    for label, outs in outputs.items():
        for kind in dict.fromkeys(t[0] for t in tests):
            sc = [correct(o, g) for (k, _, g), o in zip(tests, outs) if k == kind]
            print(f'{label:5} {kind:20} {sum(sc)}/{len(sc)}')
    with open(P + '/unseen_outputs.json', 'w') as f:
        json.dump({'tests': tests, 'outputs': outputs}, f, indent=2)


if __name__ == '__main__':
    main()
