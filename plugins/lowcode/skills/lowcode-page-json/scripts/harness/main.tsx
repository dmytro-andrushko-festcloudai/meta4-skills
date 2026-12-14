import { type Data } from '@puckeditor/core';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router';
import { type HostApi } from '@meta4/contracts';
import { createMockHost, MOCK_CONFIG } from '@meta4/sdk/testing';
import { ThemeProvider } from '@meta4/ui';

import { PageViewer } from '@lowcode/platform/page-viewer/page-viewer';
import pageData from 'page-json';

declare const __GRAPHQL_URL__: string;
declare const __PATH__: string;
declare const __ROUTE__: string;
declare const __TOKEN__: string;

const mock = createMockHost({
  config: { ...MOCK_CONFIG, api: { ...MOCK_CONFIG.api, graphql: __GRAPHQL_URL__ } },
  language: 'uk',
});
const host: HostApi = { ...mock, session: { ...mock.session, getAccessToken: async () => __TOKEN__ } };

createRoot(document.getElementById('root') as HTMLElement).render(
  <ThemeProvider>
    <MemoryRouter initialEntries={[__PATH__]}>
      <Routes>
        <Route element={<PageViewer data={pageData as unknown as Data} host={host} />} path={__ROUTE__} />
      </Routes>
    </MemoryRouter>
  </ThemeProvider>
);
