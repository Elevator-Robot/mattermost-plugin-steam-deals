import React from 'react';
import {createRoot} from 'react-dom/client';
window.React = React;
window.registerPlugin = (_, plugin) => {
    plugin.initialize({
        registerRightHandSidebarComponent: (Component) => {
            createRoot(document.getElementById('root')).render(<Component/>);
            return {toggleRHSPlugin: {}};
        },
        registerChannelHeaderButtonAction: () => {},
        registerMainMenuAction: () => {},
    }, {
        dispatch: () => {},
        getState: () => ({entities: {
            general: {config: {SiteURL: 'http://steam-deals.test'}},
            channels: {currentChannelId: 'channel123', channels: {channel123: {display_name: 'Games'}}},
        }}),
    });
};
