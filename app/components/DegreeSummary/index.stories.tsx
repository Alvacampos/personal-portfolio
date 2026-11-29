import type { Meta, StoryObj } from '@storybook/react-vite';

import { DEGREE_PROGRESS_FIXTURE as F } from '~/data/degree-progress-fixture';

import DegreeSummary from './index';

const meta: Meta<typeof DegreeSummary> = {
  title: 'Components/DegreeSummary',
  component: DegreeSummary,
};
export default meta;

type Story = StoryObj<typeof DegreeSummary>;

export const MidDegree: Story = { args: { progress: F } };

export const Syncing: Story = { args: { progress: F, sync: 'syncing' } };

export const UbpUnreachable: Story = { args: { progress: F, sync: 'error' } };

export const AllPassed: Story = {
  args: {
    progress: {
      ...F,
      summary: { ...F.summary, approved: 19, regular: 0, regularityPending: 0, blocked: 0 },
      years: F.years.map((y) => ({
        ...y,
        semesters: y.semesters.map((s) => ({
          ...s,
          subjects: s.subjects.map((x) => ({ ...x, status: 'approved' as const })),
        })),
      })),
    },
  },
};
