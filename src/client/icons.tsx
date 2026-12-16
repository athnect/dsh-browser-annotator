import * as React from 'react'

export interface IconAnnotatorProps {
  size?: number
  className?: string
}

export function IconAnnotator({ size = 16, className }: IconAnnotatorProps): React.ReactElement {
  return React.createElement(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 20 20',
      fill: 'none',
      className,
      'aria-hidden': true,
      focusable: false,
    },
    React.createElement('path', {
      key: 'corners',
      d: 'M3 7V4.5A1.5 1.5 0 0 1 4.5 3H7M13 3h2.5A1.5 1.5 0 0 1 17 4.5V7M17 13v2.5a1.5 1.5 0 0 1-1.5 1.5H13M7 17H4.5A1.5 1.5 0 0 1 3 15.5V13',
      stroke: 'currentColor',
      strokeWidth: 1.6,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
    }),
    React.createElement('path', {
      key: 'pointer',
      d: 'M8.2 8.2 15.6 11l-3.1 1.1-1.1 3.9z',
      fill: 'currentColor',
    }),
  )
}

export function IconBrowser({ size = 16, className }: IconAnnotatorProps): React.ReactElement {
  return React.createElement(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 20 20',
      fill: 'none',
      className,
      'aria-hidden': true,
      focusable: false,
    },
    React.createElement('rect', {
      key: 'frame',
      x: 2.5,
      y: 3.5,
      width: 15,
      height: 13,
      rx: 2,
      stroke: 'currentColor',
      strokeWidth: 1.5,
    }),
    React.createElement('path', {
      key: 'top',
      d: 'M2.5 7.5h15',
      stroke: 'currentColor',
      strokeWidth: 1.5,
    }),
    React.createElement('circle', {
      key: 'globe',
      cx: 10,
      cy: 11.75,
      r: 2.4,
      stroke: 'currentColor',
      strokeWidth: 1.3,
    }),
    React.createElement('path', {
      key: 'meridian',
      d: 'M7.65 11.75h4.7M10 9.35c.8.7.8 4.1 0 4.8M10 9.35c-.8.7-.8 4.1 0 4.8',
      stroke: 'currentColor',
      strokeWidth: 1,
      strokeLinecap: 'round',
    }),
  )
}
