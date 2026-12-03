// Music Recap: one menu action under Reports that opens the year-in-review dialog.
// Same pattern as MediaMonkey's own Statistics addon (samples/statistics/actions_add.js).

actions.arnaudMusicRecap = {
    title: _('Music Recap') + '...',
    icon: 'year',
    execute: function () {
        uitools.openDialog('dlgRecap', {
            show: true,
            modal: true,
            title: _('Music Recap')
        });
    }
};

window._menuItems.reports.action.submenu.push({
    action: actions.arnaudMusicRecap,
    order: 20,
    grouporder: 10
});
