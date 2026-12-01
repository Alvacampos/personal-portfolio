import type { Meta, StoryObj } from '@storybook/react-vite';

import RouteAnnouncer from './index';

// Renders a visually hidden live region — nothing visible by design. The story documents the
// component and lets the a11y addon check the region's markup.
const meta: Meta<typeof RouteAnnouncer> = {
  title: 'Components/RouteAnnouncer',
  component: RouteAnnouncer,
};
export default meta;

export const Default: StoryObj<typeof RouteAnnouncer> = {};
