import { createElement, useState } from 'react'
import { createRoot } from 'react-dom/client'

// shows only what React holds, which is what such a page would send
const Form = () => {
  const [held, hold] = useState({ email: '', password: '' })
  window.held = held
  const field = (name, type) => createElement('input', { name, type, value: held[name], onChange: ({ target }) => hold((now) => ({ ...now, [name]: target.value })) })
  return createElement('form', { onSubmit: (event) => event.preventDefault() }, field('email', 'email'), field('password', 'password'), createElement('button', null, 'Sign in'))
}

createRoot(document.getElementById('root')).render(createElement(Form))
