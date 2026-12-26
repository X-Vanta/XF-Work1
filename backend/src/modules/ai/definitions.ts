export const tools = [
  {
    'type': 'function',
    'function': {
      'name': 'get_menu',
      'description': '获取门店当前实时菜单（含价格、售罄状态、辣度、食材、过敏原、是否软烂适老及合法规格键）。每次推荐、查询菜品或加菜前必须先调用。',
      'parameters': {
        'type': 'object',
        'properties': {
          'category': {
            'type': 'string',
            'description': '可选分类名：面食、盖饭、小吃凉菜、饮品；不传则返回全部上架菜品'
          }
        },
        'additionalProperties': false
      }
    }
  },
  {
    'type': 'function',
    'function': {
      'name': 'recommend_dishes',
      'description': '向顾客展示结构化推荐菜品卡片组（只推荐，不加入购物车）。界面会自动读取菜单最新价格与图片。',
      'parameters': {
        'type': 'object',
        'properties': {
          'title': {
            'type': 'string',
            'description': '卡片组短标题，默认“推荐”，不超过 8 字'
          },
          'items': {
            'type': 'array',
            'minItems': 1,
            'maxItems': 6,
            'items': {
              'type': 'object',
              'properties': {
                'dishId': {
                  'type': 'integer',
                  'description': '必须来自 get_menu 且 soldOut=false 的菜品 ID'
                },
                'qty': {
                  'type': 'integer',
                  'minimum': 1,
                  'maximum': 10,
                  'description': '推荐份数'
                },
                'reason': {
                  'type': 'string',
                  'maxLength': 8,
                  'description': '≤8字客观做法/口感理由，严禁违禁词和功效词'
                },
                'specKey': {
                  'type': 'string',
                  'description': '可选，必须完全匹配该菜的 availableSpecKeys 之一，如“小份|不辣”'
                },
                'remark': {
                  'type': 'string',
                  'maxLength': 30,
                  'description': '可选忌口备注，如“不要香菜”'
                }
              },
              'required': [
                'dishId',
                'qty',
                'reason'
              ],
              'additionalProperties': false
            }
          },
          'quickReplies': {
            'type': 'array',
            'maxItems': 4,
            'items': {
              'type': 'string',
              'maxLength': 10
            },
            'description': '2-3 个供顾客一键点击的后续追问短语，如“再便宜点”“换一套”“就这些，帮我加上”'
          }
        },
        'required': [
          'items'
        ],
        'additionalProperties': false
      }
    }
  },
  {
    'type': 'function',
    'function': {
      'name': 'add_to_cart',
      'description': '仅在顾客明确表达要加菜（如“就这些”“帮我加上”“来一碗牛肉面”）时调用，将校验后的菜品加入购物车。',
      'parameters': {
        'type': 'object',
        'properties': {
          'items': {
            'type': 'array',
            'minItems': 1,
            'maxItems': 10,
            'items': {
              'type': 'object',
              'properties': {
                'dishId': {
                  'type': 'integer'
                },
                'qty': {
                  'type': 'integer',
                  'minimum': 1,
                  'maximum': 20
                },
                'specKey': {
                  'type': 'string',
                  'description': '必须匹配 availableSpecKeys 或省略用默认规格'
                },
                'remark': {
                  'type': 'string',
                  'maxLength': 30
                }
              },
              'required': [
                'dishId',
                'qty'
              ],
              'additionalProperties': false
            }
          }
        },
        'required': [
          'items'
        ],
        'additionalProperties': false
      }
    }
  },
  {
    'type': 'function',
    'function': {
      'name': 'remove_item',
      'description': '将顾客明确要求去掉的菜品移出购物车。',
      'parameters': {
        'type': 'object',
        'properties': {
          'dishId': {
            'type': 'integer'
          },
          'specKey': {
            'type': 'string'
          },
          'remark': {
            'type': 'string'
          },
          'qty': {
            'type': 'integer',
            'minimum': 1,
            'maximum': 99,
            'description': '要减少的数量，不传则移除该行全部数量'
          }
        },
        'required': [
          'dishId'
        ],
        'additionalProperties': false
      }
    }
  },
  {
    'type': 'function',
    'function': {
      'name': 'go_checkout',
      'description': '当顾客表示要下单、结账且购物车非空时调用，引导前端打开订单确认页由顾客本人核对下单。',
      'parameters': {
        'type': 'object',
        'properties': {},
        'additionalProperties': false
      }
    }
  }
]
