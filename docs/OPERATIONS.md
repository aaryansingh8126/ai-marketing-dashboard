# Operations manual

## Every day

1. Open Today. Read the brief and the first three actions.
2. Open Approvals. Check the earlier value, the new value and the reason before you approve.
3. Open System health if a figure looks wrong.

## Every week

- Read the weekly report and the audit.
- Move budgets in small steps. The app allows one budget change per campaign in 20 hours.
- Close finished experiments with a result, also when they failed.

## When something is wrong

| You see | Do |
| --- | --- |
| "Connect again" on a source | The platform ended the access. Press Connect |
| A source is late | System health, then Update now |
| Failed job | System health, Retry. If it fails again, read the reason shown |
| Revenue differs from Shopify | Compare the same dates and time zone. Compare with "Net sales", not "Total sales" |
| A campaign stopped halfway | It is paused at the platform. Open the draft; Retry continues with the missing parts |
| A change must be stopped now | Settings, Safety, set Analysis Only. Nothing more is sent. Campaigns already live keep running: pause them at the platform |

## Undoing a change

The platforms have no undo. The activity log shows the earlier value. Request it as a new change.

## For the person who runs the server

Give yourself plan editing. It gives no access to other organizations' data:

```bash
docker compose run --rm worker npm run operator -- person@example.com
```

Backups, updates and logs are in [DEPLOYMENT_GUIDE.md](../DEPLOYMENT_GUIDE.md).
