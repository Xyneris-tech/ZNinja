import React from 'react';

const LazySyntaxHighlighter = React.lazy(() =>
    import('./SyntaxHighlighterWrapper').then(module => ({
        default: (props) => (
            <module.SyntaxHighlighter
                style={module.vscDarkPlus}
                {...props}
            />
        )
    }))
);

export default LazySyntaxHighlighter;
