import { fireEvent, screen } from '@testing-library/react';

/** Test only: opens the one lab of the review queue, where its verdicts are. */
export async function openLab() {
  fireEvent.click(await screen.findByRole('button', { name: /^Open lab / }));
}

/** Test only: opens the first appeal of the table, or the one of a student. */
export async function openAppeal(student = '') {
  const name = new RegExp(`^Open appeal of ${student}`);
  fireEvent.click((await screen.findAllByRole('button', { name }))[0]!);
}

/** Test only: chooses a lab in the field of the form that sends a solution. */
export async function chooseLab(title: string) {
  fireEvent.click(await screen.findByRole('combobox', { name: 'Lab' }));
  fireEvent.click(await screen.findByRole('option', { name: title }));
}
