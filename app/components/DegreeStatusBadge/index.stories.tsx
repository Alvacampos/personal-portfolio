import type { Meta, StoryObj } from '@storybook/react-vite';

import DegreeStatusBadge from './index';

const meta: Meta<typeof DegreeStatusBadge> = {
  title: 'Components/DegreeStatusBadge',
  component: DegreeStatusBadge,
};
export default meta;

type Story = StoryObj<typeof DegreeStatusBadge>;

export const Passed: Story = { args: { status: 'approved', officialStatus: 'Aprobada' } };
export const FinalPending: Story = { args: { status: 'regular', officialStatus: 'Regular' } };
export const InReview: Story = {
  args: { status: 'regularityPending', officialStatus: 'Regularidad pend.' },
};
export const NotStarted: Story = { args: { status: 'blocked', officialStatus: 'No puede cursar' } };
export const WithCount: Story = { args: { status: 'approved', suffix: '9' } };
