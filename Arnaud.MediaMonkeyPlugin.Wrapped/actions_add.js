// Wrapped: one menu action under Reports that opens the year-in-review dialog.
// Same pattern as MediaMonkey's own Statistics addon (samples/statistics/actions_add.js).

actions.arnaudWrapped = {
    title: _('Wrapped') + '...',
    icon: 'year',
    execute: function () {
        uitools.openDialog('dlgWrapped', {
            show: true,
            modal: true,
            title: _('Wrapped')
        });
    }
};

window._menuItems.reports.action.submenu.push({
    action: actions.arnaudWrapped,
    order: 20,
    grouporder: 10
});
