import test from 'node:test';
import assert from 'node:assert/strict';
import {wrongOwnerAddress} from '../contact-policy.js';

const settings = {owners: ['731001']};
const peer = 'private:731002';

test('private delivery keeps statements about a parent and quotations addressed to somebody else', () => {
  for (const text of [
    '爸爸今天轮休，可以约他出去。', '爸爸早安两个字写得真好。',
    '老爸别扭了半天才接过礼物。',
    '老爸在厨房，你先替他拿一下。',
    '我的建议是这样写：「路上慢点。\n爸爸，你到了说一声。」',
    '你写的 "好！爸爸，你自己挑。" 也说得通。',
    '她记下来的是\n```\n爸爸，你听。\n```',
  ]) assert.equal(wrongOwnerAddress(text, peer, settings), false, text);
});

test('private delivery withholds an exclusive vocative to a non-owner and allows the verified owner', () => {
  for (const text of [
    '老爸，听我说。', '爸爸', '爹地你看一下。', '爸比 您慢点。',
    '爸爸晚安', '爸比早上好呀。', '老爸别着凉。', '爹地我到家啦。',
    '别急。\n爸爸～', '刚看了「在门口等」。老爸，你到了吗？',
  ]) {
    assert.equal(wrongOwnerAddress(text, peer, settings), true, text);
    assert.equal(wrongOwnerAddress(text, 'private:731001', settings), false, text);
  }
});

test('a spoken line starts at either supported QQ voice marker, even after a text introduction', () => {
  for (const mark of ['[语音]', '[语音:温柔]', '[语音：开心]']) {
    for (const lead of ['', '我录给你听：']) {
      const words=lead+mark+'老爸，你先听。';
      assert.equal(wrongOwnerAddress(words,peer,settings),true,words);
      assert.equal(wrongOwnerAddress(words,'private:731001',settings),false,words);
    }
    for (const words of [
      mark+'爸爸今天轮休，可以约他出去。',
      mark+'她当时喊的是「爸爸，你先听。」',
      '举个例子，"'+mark+'爸爸，你先听。" 这整句是她说的。',
    ]) assert.equal(wrongOwnerAddress(words,peer,settings),false,words);
  }
});
