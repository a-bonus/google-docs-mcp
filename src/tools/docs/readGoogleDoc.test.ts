import { describe, it, expect, vi } from 'vitest';
import { register } from './readGoogleDoc.js';
import { getDocsClient } from '../../clients.js';

vi.mock('../../clients.js', () => ({ getDocsClient: vi.fn(), getDriveClient: vi.fn() }));

// documents.get with includeTabsContent=true puts `lists` under tabs[].documentTab.
const item = (content: string) => ({
  paragraph: { elements: [{ textRun: { content } }], bullet: { listId: 'kix.1' } },
});

const tabbedDocument = {
  tabs: [
    {
      tabProperties: { tabId: 't.0', title: 'Tab 1' },
      documentTab: {
        body: { content: [item('first\n'), item('second\n')] },
        lists: { 'kix.1': { listProperties: { nestingLevels: [{ glyphType: 'DECIMAL' }] } } },
      },
    },
  ],
};

describe('readDocument with tabId', () => {
  it('keeps numbered lists numbered in markdown', async () => {
    vi.mocked(getDocsClient).mockResolvedValue({
      documents: { get: vi.fn(async () => ({ data: tabbedDocument })) },
    } as any);
    let execute: any;
    register({ addTool: (tool: any) => (execute = tool.execute) } as any);

    const markdown = await execute(
      { documentId: 'doc123', format: 'markdown', tabId: 't.0' },
      { log: { info: vi.fn(), error: vi.fn() } }
    );

    expect(markdown).toContain('1. first\n1. second');
  });
});
