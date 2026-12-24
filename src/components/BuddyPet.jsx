import React, { useRef, useState, useEffect } from 'react';

const DRAG_THRESHOLD_PX = 4;

const BuddyPet = ({
    onRestore,
    isStealth = false,
    isStreaming = false,
    hasUnreadDone = false,
    isExiting = false
}) => {
    const dragRef = useRef({
        active: false,
        moved: false,
        startX: 0,
        startY: 0,
        lastX: 0,
        lastY: 0
    });
    const [isHovered, setIsHovered] = useState(false);
    const [isDragging, setIsDragging] = useState(false);
    const [eyeOffset, setEyeOffset] = useState({ x: 0, y: 0 });
    const [isPageHidden, setIsPageHidden] = useState(() => document.hidden);

    useEffect(() => {
        const onVisibilityChange = () => setIsPageHidden(document.hidden);
        document.addEventListener('visibilitychange', onVisibilityChange);
        return () => document.removeEventListener('visibilitychange', onVisibilityChange);
    }, []);

    useEffect(() => {
        if (!window.electron?.onBuddyEyeOffset) return;
        return window.electron.onBuddyEyeOffset(({ x, y }) => {
            if (dragRef.current.active || document.hidden) return;
            setEyeOffset({
                x: Math.max(-1, Math.min(1, x)) * 3.4,
                y: Math.max(-1, Math.min(1, y)) * 2.1
            });
        });
    }, []);

    const handlePointerDown = (e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        dragRef.current = {
            active: true,
            moved: false,
            startX: e.screenX,
            startY: e.screenY,
            lastX: e.screenX,
            lastY: e.screenY
        };
    };

    const handlePointerMove = (e) => {
        const state = dragRef.current;
        if (!state.active) return;

        const totalDx = e.screenX - state.startX;
        const totalDy = e.screenY - state.startY;
        const distance = Math.hypot(totalDx, totalDy);

        if (!state.moved && distance > DRAG_THRESHOLD_PX) {
            state.moved = true;
            setIsDragging(true);
            setEyeOffset({ x: 0, y: 0 });
        }

        if (state.moved) {
            const dx = e.screenX - state.lastX;
            const dy = e.screenY - state.lastY;
            state.lastX = e.screenX;
            state.lastY = e.screenY;
            if (dx !== 0 || dy !== 0) {
                window.electron?.moveWindowBy?.(dx, dy);
            }
        }
    };

    const handlePointerUp = (e) => {
        const state = dragRef.current;
        if (!state.active) return;
        if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
        }
        const wasMoved = state.moved;
        state.active = false;
        state.moved = false;
        setIsDragging(false);

        if (!wasMoved && typeof onRestore === 'function') {
            onRestore();
        }
    };

    const handlePointerCancel = () => {
        dragRef.current.active = false;
        dragRef.current.moved = false;
        setIsDragging(false);
    };

    const motionPaused = isPageHidden || isDragging;
    const bodyAnimClass = motionPaused
        ? ''
        : hasUnreadDone
            ? 'buddy-hop'
            : 'buddy-float';

    const tailAnimClass = motionPaused ? '' : 'buddy-sway';
    const eyeAnimClass = motionPaused
        ? ''
        : isStreaming
            ? 'buddy-scan'
            : 'buddy-blink';

    return (
        <div
            className={`w-screen h-screen bg-transparent flex items-center justify-center overflow-hidden select-none ${isExiting ? 'buddy-pet-exit' : 'buddy-pet-enter'}`}
        >
            <button
                type="button"
                aria-label="Restore ZNinja from Buddy Mode"
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerCancel}
                onMouseEnter={() => setIsHovered(true)}
                onMouseLeave={() => setIsHovered(false)}
                className={`relative w-[84px] h-[84px] flex items-center justify-center bg-transparent border-0 outline-none focus:outline-none ${bodyAnimClass}`}
                style={{
                    opacity: isStealth ? (isHovered ? 0.92 : 0.72) : 1,
                    transform: isDragging ? 'scale(1.06)' : isHovered ? 'scale(1.05)' : undefined,
                    transition: 'opacity 180ms ease, transform 200ms cubic-bezier(0.23, 1, 0.32, 1)',
                    touchAction: 'none'
                }}
            >
                {/* Borderless atmospheric hover aura */}
                <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-[2px] rounded-full"
                    style={{
                        background: 'radial-gradient(circle, rgba(255, 255, 255, 0.14) 0%, rgba(255, 255, 255, 0.04) 42%, rgba(255, 255, 255, 0) 72%)',
                        opacity: isHovered && !isDragging ? 1 : 0,
                        transform: isHovered && !isDragging ? 'scale(1)' : 'scale(0.86)',
                        transition: 'opacity 220ms cubic-bezier(0.23, 1, 0.32, 1), transform 260ms cubic-bezier(0.23, 1, 0.32, 1)'
                    }}
                />

                <svg
                    width="76"
                    height="76"
                    viewBox="0 0 80 80"
                    fill="none"
                    xmlns="http://www.w3.org/2000/svg"
                    className="pointer-events-none relative"
                    aria-hidden="true"
                >
                    <defs>
                        {/* 3D radial hood lighting (key light upper-left, subtle bounce bottom) */}
                        <radialGradient id="buddyHoodGrad" cx="34%" cy="26%" r="74%" fx="30%" fy="22%">
                            <stop offset="0%" stopColor="#2c2c31" />
                            <stop offset="40%" stopColor="#141417" />
                            <stop offset="82%" stopColor="#070708" />
                            <stop offset="100%" stopColor="#111114" />
                        </radialGradient>
                        {/* Directional 3D rim light */}
                        <linearGradient id="buddyRimGrad" x1="22" y1="12" x2="58" y2="62" gradientUnits="userSpaceOnUse">
                            <stop offset="0%" stopColor="rgba(255, 255, 255, 0.24)" />
                            <stop offset="35%" stopColor="rgba(255, 255, 255, 0.09)" />
                            <stop offset="72%" stopColor="rgba(255, 255, 255, 0.02)" />
                            <stop offset="100%" stopColor="rgba(255, 255, 255, 0.09)" />
                        </linearGradient>
                        {/* Brushed silver-white headband wrapping around 3D sphere */}
                        <linearGradient id="buddyBandGrad" x1="16" y1="30" x2="64" y2="30" gradientUnits="userSpaceOnUse">
                            <stop offset="0%" stopColor="#9c9ca4" />
                            <stop offset="24%" stopColor="#e6e6eb" />
                            <stop offset="46%" stopColor="#ffffff" />
                            <stop offset="72%" stopColor="#d4d4da" />
                            <stop offset="100%" stopColor="#8e8e96" />
                        </linearGradient>
                        <linearGradient id="buddyTailTopGrad" x1="54" y1="29" x2="71" y2="25" gradientUnits="userSpaceOnUse">
                            <stop offset="0%" stopColor="#f4f4f6" />
                            <stop offset="100%" stopColor="#b8b8c0" />
                        </linearGradient>
                        <linearGradient id="buddyTailBottomGrad" x1="54" y1="33" x2="72" y2="37" gradientUnits="userSpaceOnUse">
                            <stop offset="0%" stopColor="#d4d4da" />
                            <stop offset="100%" stopColor="#8c8c94" />
                        </linearGradient>
                        <linearGradient id="buddyCrestGrad" x1="34" y1="26" x2="46" y2="31" gradientUnits="userSpaceOnUse">
                            <stop offset="0%" stopColor="#25252a" />
                            <stop offset="100%" stopColor="#0a0a0c" />
                        </linearGradient>
                        {/* Deep recessed visor glass */}
                        <linearGradient id="buddyVisorGrad" x1="40" y1="35" x2="40" y2="48.5" gradientUnits="userSpaceOnUse">
                            <stop offset="0%" stopColor="#020203" />
                            <stop offset="65%" stopColor="#08080a" />
                            <stop offset="100%" stopColor="#141418" />
                        </linearGradient>
                    </defs>

                    {/* Soft grounded shadow */}
                    <ellipse
                        cx="40"
                        cy="68"
                        rx="19"
                        ry="4"
                        fill="rgba(0, 0, 0, 0.56)"
                    />

                    {/* Swaying headband tails */}
                    <g className={tailAnimClass} style={{ transformOrigin: '54px 31px' }}>
                        <path
                            d="M54 29C61 25 66 23 71 25C68 29 63 32 56 33Z"
                            fill="url(#buddyTailTopGrad)"
                            fillOpacity={isHovered ? '1' : '0.92'}
                        />
                        <path
                            d="M54 32C62 31 68 33 72 37C66 38 60 37 54 35Z"
                            fill="url(#buddyTailBottomGrad)"
                            fillOpacity={isHovered ? '0.96' : '0.86'}
                        />
                    </g>

                    {/* Chibi ninja body / hood */}
                    <path
                        d="M40 12C24.5 12 15 22.8 15 38.2C15 52.8 23.4 62 40 62C56.6 62 65 52.8 65 38.2C65 22.8 55.5 12 40 12Z"
                        fill="url(#buddyHoodGrad)"
                        stroke="url(#buddyRimGrad)"
                        strokeWidth="1.4"
                    />

                    {/* Subtle top-left satin catchlight for 3D curvature */}
                    <path
                        d="M24 22.5C28.8 17.8 34.4 15.6 40 15.6C44.8 15.6 49.4 17.1 53.5 20.4"
                        stroke={isHovered ? 'rgba(255,255,255,0.30)' : 'rgba(255,255,255,0.18)'}
                        strokeWidth="1.35"
                        strokeLinecap="round"
                        style={{ transition: 'stroke 200ms ease' }}
                    />

                    {/* Headband wrap */}
                    <path
                        d="M17.5 29.5C24.5 26 32 24.8 40 24.8C48 24.8 55.5 26 62.5 29.5L63.5 34.2C56 30.8 48 29.5 40 29.5C32 29.5 24 30.8 16.5 34.2L17.5 29.5Z"
                        fill="url(#buddyBandGrad)"
                    />

                    {/* Minimal metal crest plate on headband */}
                    <rect
                        x="34"
                        y="26.2"
                        width="12"
                        height="4.6"
                        rx="1.6"
                        fill="url(#buddyCrestGrad)"
                        stroke="rgba(255,255,255,0.26)"
                        strokeWidth="0.7"
                    />
                    <circle cx="40" cy="28.5" r="0.95" fill="#e4e4e7" />

                    {/* Eye visor cutout */}
                    <rect
                        x="22"
                        y="35"
                        width="36"
                        height="13.5"
                        rx="6.75"
                        fill="url(#buddyVisorGrad)"
                        stroke="rgba(255,255,255,0.09)"
                        strokeWidth="0.8"
                    />

                    {/* Expressive eyes */}
                    <g
                        style={{
                            transform: `translate(${eyeOffset.x.toFixed(2)}px, ${eyeOffset.y.toFixed(2)}px)`,
                            filter: isHovered && !isDragging ? 'drop-shadow(0 0 3px rgba(255, 255, 255, 0.55))' : 'none',
                            transition: isDragging ? 'none' : 'transform 130ms cubic-bezier(0.22, 1, 0.36, 1), filter 200ms ease'
                        }}
                    >
                        <g className={eyeAnimClass} style={{ transformOrigin: '40px 41.75px' }}>
                            <rect
                                x="29"
                                y={isHovered ? '38.4' : isStreaming ? '40.1' : '39'}
                                width="6"
                                height={isHovered ? '6.6' : isStreaming ? '3.4' : '5.5'}
                                rx="3"
                                fill="#ffffff"
                            />
                            <rect
                                x="45"
                                y={isHovered ? '38.4' : isStreaming ? '40.1' : '39'}
                                width="6"
                                height={isHovered ? '6.6' : isStreaming ? '3.4' : '5.5'}
                                rx="3"
                                fill="#ffffff"
                            />
                        </g>
                    </g>
                </svg>
            </button>
        </div>
    );
};

export default BuddyPet;
