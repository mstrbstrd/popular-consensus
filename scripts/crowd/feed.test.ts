import assert from "node:assert/strict";
import { test } from "node:test";
import { memberName, topics } from "../../apps/web/src/fictional-feed.ts";
import { checkDiscussion, visitors } from "./feed.ts";

test("each real feed run schedules 300 different fictional voters and 54 ordered comments", () => {
  const members = new Set<string>();
  assert.equal(topics.length, 3);
  for (const [topic, spec] of topics.entries()) {
    const people = visitors(topic);
    assert.equal(people.length, 100);
    for (const { person } of people) {
      assert.equal(person % 3, topic);
      members.add(memberName(person));
    }
    assert.equal(spec.comments.length, 18);
    assert.deepEqual(people.flatMap(person => person.line ?? []), spec.comments.map((_, i) => i));
  }
  assert.equal(members.size, 300);
});

test("verification requires the stored discussion to match every published comment and author", () => {
  const expected = topics[0].comments.map((body, i) => ({ id: "comment-" + i, body, authorId: "visitor-" + i }));
  const discussion = expected.map(post => ({ ...post, questionId: "poll", status: "Published", kind: "Comment" }));
  const thread = { questionId: "poll", discussion };
  checkDiscussion("poll", expected, thread);
  assert.throws(() => checkDiscussion("other", expected, thread));
  assert.throws(() => checkDiscussion("poll", expected, { ...thread, discussion: discussion.slice(1) }));
  for (const change of [{ body: "" }, { authorId: "other" }, { questionId: "other" }, { kind: "Question" },
    { status: "Hidden" }, discussion[1]]) {
    const altered = [{ ...discussion[0], ...change }, ...discussion.slice(1)];
    assert.throws(() => checkDiscussion("poll", expected, { ...thread, discussion: altered }));
  }
});
