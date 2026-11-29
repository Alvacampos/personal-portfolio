import type { Meta, StoryObj } from '@storybook/react-vite';

import { DEGREE_PROGRESS_FIXTURE as F } from '~/data/degree-progress-fixture';

import DegreeTree from './index';

const meta: Meta<typeof DegreeTree> = {
  title: 'Components/DegreeTree',
  component: DegreeTree,
};
export default meta;

type Story = StoryObj<typeof DegreeTree>;

export const MidDegree: Story = { args: { progress: F } };

export const JustStarted: Story = {
  args: {
    progress: {
      ...F,
      years: F.years.map((y) => ({
        ...y,
        semesters: y.semesters.map((s) => ({
          ...s,
          subjects: s.subjects.map((x) =>
            s.semester === 1
              ? { ...x, status: 'regular' as const, finalGrade: null }
              : { ...x, status: 'blocked' as const, finalGrade: null, evaluations: [] }
          ),
        })),
      })),
    },
  },
};
