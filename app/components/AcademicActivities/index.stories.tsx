import type { Meta, StoryObj } from '@storybook/react-vite';

import { DEGREE_PROGRESS_FIXTURE as F } from '~/data/degree-progress-fixture';

import AcademicActivities from './index';

const meta: Meta<typeof AcademicActivities> = {
  title: 'Components/AcademicActivities',
  component: AcademicActivities,
};
export default meta;

type Story = StoryObj<typeof AcademicActivities>;

export const CurrentTerm: Story = { args: { progress: F } };

export const Empty: Story = {
  args: {
    progress: {
      ...F,
      years: F.years.map((y) => ({
        ...y,
        semesters: y.semesters.map((s) => ({
          ...s,
          subjects: s.subjects.map((x) => ({ ...x, evaluations: [] })),
        })),
      })),
    },
  },
};
