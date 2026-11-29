// Device targeting for a new Amazon binary, carried over from the binary it
// replaces. A device stays targeted only if the previous binary targeted it:
// Martie ships to Fire tablets, and a fresh upload may come back targeting
// every compatible device, Fire TVs included. Devices Amazon marks DISABLED
// (incompatible with the binary) are left alone.
const GROUPS = ['amazonDevices', 'nonAmazonDevices'];

// Sets the statuses on `after` in place. Returns how many it changed, the
// previously targeted devices the new binary cannot run on (`dropped`), and
// the compatible devices the previous binary did not list or could not run
// on (`untargeted`), which stay off until someone targets them.
export function carryTargeting(before, after) {
  const result = {changed: 0, dropped: [], untargeted: []};
  for (const group of GROUPS) {
    const previous = new Map(
      (before?.[group] ?? []).map((device) => [device.id, device.status]),
    );
    for (const device of after?.[group] ?? []) {
      const was = previous.get(device.id);
      const label = device.name ?? device.id;
      if (device.status === 'DISABLED') {
        if (was === 'TARGETING') {
          result.dropped.push(label);
        }
        continue;
      }
      if (was === undefined || was === 'DISABLED') {
        result.untargeted.push(label);
      }
      const wanted = was === 'TARGETING' ? 'TARGETING' : 'NOT_TARGETING';
      if (device.status !== wanted) {
        device.status = wanted;
        result.changed += 1;
      }
    }
  }
  return result;
}

export function targetedDevices(targeting) {
  return GROUPS.flatMap((group) => targeting?.[group] ?? [])
    .filter((device) => device.status === 'TARGETING')
    .map((device) => device.name ?? device.id);
}
