import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../clients.js', () => ({
  getDocsClient: vi.fn(),
}));

import { getDocsClient } from '../../clients.js';
import { register } from './replaceDocumentWithMarkdown.js';

const mockLog = { info: vi.fn(), error: vi.fn(), warn: vi.fn() };
const MARKDOWN = '# Title\n\n## Section\n\nBody text.\n\n- one\n- two';

let toolExecute: (args: any, context: any) => Promise<string>;
register({ addTool: (config: any) => (toolExecute = config.execute) } as any);

/** Runs the tool against a mocked Docs client and returns every request sent, in order. */
async function runReplace(args: Record<string, unknown> = {}) {
  const contentWithEnd = (endIndex: number) => {
    const body = { content: [{ startIndex: 1, endIndex }] };
    return {
      data: args.tabId
        ? { tabs: [{ tabProperties: { tabId: args.tabId }, documentTab: { body } }] }
        : { body },
    };
  };
  const batchUpdate = vi.fn().mockResolvedValue({ data: {} });
  const get = vi
    .fn()
    .mockResolvedValueOnce(contentWithEnd(50)) // original document
    .mockResolvedValueOnce(contentWithEnd(2)); // surviving empty paragraph
  vi.mocked(getDocsClient).mockResolvedValue({ documents: { get, batchUpdate } } as any);

  await toolExecute(
    { documentId: 'doc1', markdown: MARKDOWN, firstHeadingAsTitle: true, ...args },
    { log: mockLog }
  );
  return batchUpdate.mock.calls.flatMap(([params]) => params.requestBody.requests as any[]);
}

const isNormalTextReset = (r: any) =>
  r.updateParagraphStyle?.paragraphStyle.namedStyleType === 'NORMAL_TEXT';

describe('replaceDocumentWithMarkdown', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // Issue #149: inserted paragraphs copy the style of the paragraph that
  // survives the delete, so a leftover HEADING_2 spread to the whole body.
  it('resets the surviving paragraph to NORMAL_TEXT between the delete and the insert', async () => {
    const requests = await runReplace();

    const resetIndex = requests.findIndex(isNormalTextReset);
    expect(requests[resetIndex]?.updateParagraphStyle).toEqual({
      range: { startIndex: 1, endIndex: 2 },
      paragraphStyle: { namedStyleType: 'NORMAL_TEXT' },
      fields: 'namedStyleType',
    });
    expect(resetIndex).toBeGreaterThan(requests.findIndex((r) => r.deleteContentRange));
    expect(resetIndex).toBeLessThan(requests.findIndex((r) => r.insertText));
  });

  it('applies headings and bullets after the reset', async () => {
    const requests = await runReplace();
    const afterReset = requests.slice(requests.findIndex(isNormalTextReset) + 1);

    expect(
      afterReset.map((r) => r.updateParagraphStyle?.paragraphStyle.namedStyleType).filter(Boolean)
    ).toEqual(['TITLE', 'HEADING_2']);
    expect(afterReset.filter((r) => r.createParagraphBullets)).toHaveLength(1);
    expect(afterReset.some((r) => r.deleteParagraphBullets)).toBe(false);
  });

  it('targets the requested tab', async () => {
    const requests = await runReplace({ tabId: 'tab1' });

    expect(requests.find(isNormalTextReset)?.updateParagraphStyle.range).toEqual({
      startIndex: 1,
      endIndex: 2,
      tabId: 'tab1',
    });
  });

  it('does not touch live paragraph styles in suggest mode', async () => {
    const requests = await runReplace({ suggestMode: true });

    expect(requests.some(isNormalTextReset)).toBe(false);
  });
});
