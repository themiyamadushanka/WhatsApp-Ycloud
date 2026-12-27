const options = [
  {
    id: 'omixelo_services', title: 'Our services',
    answer: 'We build custom software, AI tools and automations. We also offer STEM education. Explore our work at https://omixelo.com'
  },
  {
    id: 'omixelo_quote', title: 'Get a quote',
    answer: 'Pricing depends on the project. Email contact@omixelo.com with what you want to build and your target date to request a quote.'
  },
  {
    id: 'omixelo_contact', title: 'Contact us',
    answer: 'You can reach the Omixelo team at contact@omixelo.com or call +94 70 146 4455.'
  }
];

export function getReply(message) {
  const selection = message.interactive?.button_reply?.id ?? message.button?.payload;
  const choice = options.find(option => option.id === selection);
  if (choice) {
    return { type: 'text', text: { body: choice.answer + '\n\nType menu to see the options again.' } };
  }

  const input = message.text?.body?.trim() ?? '';
  if (/^(hi|hello|hey|menu|test|start|හෙලෝ|ආයුබෝවන්)[.!?\s]*$/iu.test(input)) {
    return {
      type: 'interactive',
      interactive: {
        type: 'button',
        body: { text: 'Hi! Welcome to Omixelo 👋 How can we help you today?' },
        action: {
          buttons: options.map(({ id, title }) => ({ type: 'reply', reply: { id, title } }))
        }
      }
    };
  }

  return { type: 'text', text: { body: 'Thanks for reaching out. We’ve received your message. Type menu to see our options.' } };
}
