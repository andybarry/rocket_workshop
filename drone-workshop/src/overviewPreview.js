// The laptop on the Robotics Overview card runs the IDE in its own frame.
// Never read or overwrite a student's code or instruction progress there.
export const isOverviewPreview = window.self !== window.top &&
  new URLSearchParams(window.location.search).get('preview') === 'overview';

const previewState = new Map([
  ['droneWorkshopInstructionsState', JSON.stringify({
    currentPage: 20, // The instructions use zero-based indexes.
    completedPages: [],
    hasStarted: true,
    page21SelectionBoxSelected: true
  })]
]);

const previewStorage = {
  getItem: key => previewState.get(key) ?? null,
  setItem: (key, value) => previewState.set(key, value),
  removeItem: key => previewState.delete(key)
};

export function workshopStorage() {
  return isOverviewPreview ? previewStorage : window.localStorage;
}

// Wrap the firmware's five fields to fit the narrow laptop monitor.
// These are simulated controller inputs with the drone on the table.
export function previewSerialLine(index) {
  const sample = Math.floor(index / 4);
  switch (index % 4) {
    case 0: return `Roll: ${50 + Math.round(8 * Math.sin(sample / 3))}    Pitch: ${50 + Math.round(6 * Math.cos(sample / 4))}\n`;
    case 1: return 'Yaw: 50     Throttle: 0\n';
    case 2: return 'Alt (m): 0.00\n';
    default: return '--------------------------\n';
  }
}
